/**
 * A small in-memory MongoDB for route tests. It supports only what the app uses,
 * and throws on anything else so a test can't pass by accident.
 */
import { ObjectId } from "mongodb";

const clone = (value) => {
  if (value === null || typeof value !== "object" || value instanceof ObjectId) return value;
  if (value instanceof Date) return new Date(value);
  if (Array.isArray(value)) return value.map(clone);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
};

const get = (doc, path) =>
  path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), doc);

function set(doc, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  let target = doc;
  for (const key of keys) target = target[key] ??= {};
  target[last] = value;
}

function unset(doc, path) {
  const keys = path.split(".");
  const last = keys.pop();
  const target = keys.length ? get(doc, keys.join(".")) : doc;
  if (target) delete target[last];
}

const plain = (value) => (value instanceof Date ? value.getTime() : value);
const same = (a, b) => JSON.stringify(plain(a) ?? null) === JSON.stringify(plain(b) ?? null);

function matchValue(value, want) {
  if (want instanceof RegExp) return typeof value === "string" && want.test(value);
  const isOps =
    want && typeof want === "object" && !(want instanceof Date) && !(want instanceof ObjectId) && !Array.isArray(want) &&
    Object.keys(want).some((key) => key.startsWith("$"));
  if (!isOps) return same(value, want) || (Array.isArray(value) && value.some((v) => same(v, want)));
  return Object.entries(want).every(([op, x]) => {
    if (op === "$in") return x.some((candidate) => matchValue(value, candidate));
    if (op === "$nin") return !x.some((candidate) => matchValue(value, candidate));
    if (op === "$ne") return !matchValue(value, x);
    if (op === "$exists") return (value !== undefined) === x;
    if (op === "$type") return typeof value === x;
    if (value == null) return false;
    if (op === "$gt") return plain(value) > plain(x);
    if (op === "$gte") return plain(value) >= plain(x);
    if (op === "$lt") return plain(value) < plain(x);
    if (op === "$lte") return plain(value) <= plain(x);
    throw new Error(`memoryMongo: unsupported operator ${op}`);
  });
}

export function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, want]) => {
    if (key === "$or") return want.some((part) => matches(doc, part));
    if (key === "$and") return want.every((part) => matches(doc, part));
    if (key === "$expr") return Boolean(evaluate(want, doc));
    if (key.startsWith("$")) throw new Error(`memoryMongo: unsupported ${key}`);
    return matchValue(get(doc, key), want);
  });
}

/** The part of MongoDB's expression language that our updates use. */
function evaluate(expr, doc) {
  if (typeof expr === "string") return expr.startsWith("$") ? get(doc, expr.slice(1)) : expr;
  if (expr === null || typeof expr !== "object" || expr instanceof Date || expr instanceof ObjectId) return expr;
  if (Array.isArray(expr)) return expr.map((item) => evaluate(item, doc));
  const [op, arg] = Object.entries(expr)[0];
  if (op === "$literal") return arg;
  if (op === "$cond") return evaluate(evaluate(arg[0], doc) ? arg[1] : arg[2], doc);
  if (op === "$and") return arg.every((item) => evaluate(item, doc));
  if (op === "$or") return arg.some((item) => evaluate(item, doc));
  const [a, b, ...rest] = evaluate(arg, doc);
  if (op === "$eq") return same(a, b);
  if (op === "$in") return b.some((item) => same(a, item));
  if (op === "$gte") return a >= b;
  if (op === "$add") return [a, b, ...rest].reduce((sum, item) => sum + item, 0);
  if (op === "$subtract") return a - b;
  if (op === "$ifNull") return a ?? b;
  throw new Error(`memoryMongo: unsupported expression ${op}`);
}

function applyUpdate(doc, update, inserting) {
  if (Array.isArray(update)) {
    for (const stage of update) {
      const values = Object.entries(stage.$set).map(([path, expr]) => [path, evaluate(expr, doc)]);
      for (const [path, value] of values) set(doc, path, clone(value));
    }
    return;
  }
  for (const [op, fields] of Object.entries(update)) {
    for (const [path, value] of Object.entries(fields)) {
      if (op === "$set") set(doc, path, clone(value));
      else if (op === "$setOnInsert") inserting && set(doc, path, clone(value));
      else if (op === "$unset") unset(doc, path);
      else if (op === "$inc") set(doc, path, (get(doc, path) ?? 0) + value);
      else if (op === "$addToSet") {
        const list = get(doc, path) ?? [];
        if (!list.some((item) => same(item, value))) set(doc, path, [...list, clone(value)]);
      } else if (op === "$pull") set(doc, path, (get(doc, path) ?? []).filter((item) => !matchValue(item, value)));
      else if (op === "$push") set(doc, path, [...(get(doc, path) ?? []), clone(value)]);
      else throw new Error(`memoryMongo: unsupported update ${op}`);
    }
  }
}

export function createMemoryMongo(seed = {}) {
  const store = new Map();
  const docsOf = (name) => {
    if (!store.has(name)) store.set(name, []);
    return store.get(name);
  };
  for (const [name, docs] of Object.entries(seed)) {
    store.set(name, docs.map((doc) => ({ _id: new ObjectId(), ...clone(doc) })));
  }

  const collection = (name) => {
    const insert = (doc) => {
      const docs = docsOf(name);
      const full = { _id: new ObjectId(), ...clone(doc) };
      if (docs.some((existing) => same(existing._id, full._id))) {
        throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      }
      docs.push(full);
      return full;
    };
    const update = (filter, change, options = {}) => {
      const doc = docsOf(name).find((candidate) => matches(candidate, filter));
      if (doc) {
        applyUpdate(doc, change, false);
        return { doc, matched: 1, inserted: false };
      }
      if (!options.upsert) return { doc: null, matched: 0, inserted: false };
      const fresh = {};
      for (const [key, value] of Object.entries(filter)) {
        const literal = !(value && typeof value === "object" && !(value instanceof Date) && !(value instanceof ObjectId));
        if (!key.startsWith("$") && literal) set(fresh, key, value);
      }
      applyUpdate(fresh, change, true);
      return { doc: insert(fresh), matched: 0, inserted: true };
    };
    return {
      createIndex: async () => name,
      async findOne(filter) {
        return clone(docsOf(name).find((doc) => matches(doc, filter)) ?? null);
      },
      find(filter = {}) {
        let result = docsOf(name).filter((doc) => matches(doc, filter));
        const cursor = {
          sort(spec) {
            result = [...result].sort((a, b) => {
              for (const [key, direction] of Object.entries(spec)) {
                const [x, y] = [plain(get(a, key)), plain(get(b, key))];
                if (x !== y) return (x > y ? 1 : -1) * direction;
              }
              return 0;
            });
            return cursor;
          },
          skip(count) {
            result = result.slice(count);
            return cursor;
          },
          limit(count) {
            result = result.slice(0, count);
            return cursor;
          },
          project: () => cursor,
          toArray: async () => clone(result),
          next: async () => clone(result[0] ?? null),
        };
        return cursor;
      },
      countDocuments: async (filter) => docsOf(name).filter((doc) => matches(doc, filter)).length,
      async insertOne(doc) {
        return { insertedId: insert(doc)._id };
      },
      async updateOne(filter, change, options) {
        const { matched, inserted, doc } = update(filter, change, options);
        return {
          matchedCount: matched,
          modifiedCount: matched,
          upsertedCount: inserted ? 1 : 0,
          upsertedId: inserted ? doc._id : null,
        };
      },
      async findOneAndUpdate(filter, change, options = {}) {
        const before = clone(
          docsOf(name).find((candidate) => matches(candidate, filter)) ?? null
        );
        const { doc } = update(filter, change, options);
        return options.returnDocument === "after" ? clone(doc) : before;
      },
      async deleteOne(filter) {
        const docs = docsOf(name);
        const index = docs.findIndex((doc) => matches(doc, filter));
        if (index >= 0) docs.splice(index, 1);
        return { deletedCount: index >= 0 ? 1 : 0 };
      },
      async deleteMany(filter) {
        const docs = docsOf(name);
        const keep = docs.filter((doc) => !matches(doc, filter));
        store.set(name, keep);
        return { deletedCount: docs.length - keep.length };
      },
    };
  };

  // Enough of a client for code that runs its writes in a transaction.
  const client = {
    topology: { description: { type: "ReplicaSetWithPrimary" } },
    startSession: () => ({ withTransaction: (work) => work(), endSession: async () => {} }),
  };
  return { collection, client, docs: (name) => docsOf(name) };
}

/** Makes this database the one that `getDb()` returns in route tests. */
export function installMemoryMongo(seed) {
  const db = createMemoryMongo(seed);
  globalThis.__novaChatRouteTestDb = db;
  return db;
}

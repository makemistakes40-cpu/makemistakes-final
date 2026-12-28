import { createMemoryMongo } from "./memoryMongo.mjs";

/**
 * Almost every route also checks that the login wasn't ended and counts
 * attempts. Tests that bring a small database of their own don't have to know
 * about that: these collections then live in memory beside it.
 */
const EVERYWHERE = new Set(["session_blocks", "rate_limits"]);
const beside = new WeakMap();

export async function getDb() {
  const db = globalThis.__novaChatRouteTestDb;
  if (!db) throw new Error("Nova route test database fixture is not configured");
  if (db.docs) return db; // a full in-memory database
  if (!beside.has(db)) {
    const extra = createMemoryMongo();
    beside.set(
      db,
      new Proxy(db, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          if (key === "collection") {
            return (name) => (EVERYWHERE.has(name) ? extra.collection(name) : target.collection(name));
          }
          return typeof value === "function" ? value.bind(target) : value;
        },
      })
    );
  }
  return beside.get(db);
}

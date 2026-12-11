import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "journey-user-data-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://journey-user-data-test.invalid/test";

const [{ GET, POST }, { signSessionToken }, { DEFAULT_PROBLEM_ID }] = await Promise.all([
  import("../../src/app/api/journey/user-data/route.ts"),
  import("../../src/lib/authSession.ts"),
  import("../../src/lib/problemId.ts"),
]);

class JourneyTestCollection {
  constructor(documents = [], options = {}) {
    this.documents = documents;
    this.updateOneOverride = options.updateOneOverride || null;
  }

  matches(document, query) {
    return Object.entries(query).every(([key, value]) => {
      const actual = document[key];
      if (value && typeof value === "object") {
        if ("$in" in value) {
          const list = Array.isArray(actual) ? actual : [actual];
          return list.some((item) => value.$in.includes(item));
        }
      }
      if (Array.isArray(actual)) return actual.includes(value);
      return actual === value;
    });
  }

  async findOne(query) {
    return structuredClone(this.documents.find((d) => this.matches(d, query)) || null);
  }

  async insertOne(document) {
    const doc = structuredClone(document);
    if (!doc._id) {
      doc._id = crypto.randomUUID();
    }
    this.documents.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  }

  find(query) {
    let matches = this.documents.filter((d) => this.matches(d, query));
    const cursor = {
      sort() {
        return cursor;
      },
      limit(count) {
        matches = matches.slice(0, count);
        return cursor;
      },
      async toArray() {
        return structuredClone(matches);
      },
    };
    return cursor;
  }

  async updateOne(query, update, options = {}) {
    if (this.updateOneOverride) {
      return await this.updateOneOverride(query, update, options, this);
    }

    let document = this.documents.find((d) => this.matches(d, query));
    let matchedCount = 0;
    let upsertedCount = 0;

    if (!document) {
      if (!options.upsert) {
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
      }
      document = {};
      for (const [key, value] of Object.entries(query)) {
        if (value && typeof value === "object") continue;
        document[key] = value;
      }
      if (update.$setOnInsert) {
        Object.assign(document, structuredClone(update.$setOnInsert));
      }
      this.documents.push(document);
      upsertedCount = 1;
    } else {
      matchedCount = 1;
    }

    if (update.$set) {
      for (const [key, value] of Object.entries(update.$set)) {
        if (key.includes(".")) {
          const parts = key.split(".");
          let target = document;
          for (let i = 0; i < parts.length - 1; i++) {
            if (!target[parts[i]] || typeof target[parts[i]] !== "object") {
              target[parts[i]] = {};
            }
            target = target[parts[i]];
          }
          target[parts[parts.length - 1]] = structuredClone(value);
        } else {
          document[key] = structuredClone(value);
        }
      }
    }

    return {
      acknowledged: true,
      matchedCount,
      modifiedCount: matchedCount,
      upsertedCount,
      upsertedId: upsertedCount ? document._id || "upserted-id" : null,
    };
  }
}

class JourneyTestDb {
  constructor() {
    this.collections = new Map();
  }

  collection(name) {
    if (!this.collections.has(name)) {
      this.collections.set(name, new JourneyTestCollection());
    }
    return this.collections.get(name);
  }
}

function setupTestEnv(docs = {}, options = {}) {
  const db = new JourneyTestDb();
  for (const [name, list] of Object.entries(docs)) {
    db.collections.set(
      name,
      new JourneyTestCollection(list, name === "user_journeys" ? options : {})
    );
  }
  if (!db.collections.has("user_journeys") && options.updateOneOverride) {
    db.collections.set("user_journeys", new JourneyTestCollection([], options));
  }
  globalThis.__novaChatRouteTestDb = db;
  globalThis.__novaPrismaMock = {
    subscription: { findUnique: async () => null },
    user: {
      findUnique: async () => ({ id: "prisma-user-1", entitledProblemId: DEFAULT_PROBLEM_ID }),
      updateMany: async () => ({ count: 1 }),
    },
  };
  return db;
}

function makeRequest(method, userId, body = null, problemId = DEFAULT_PROBLEM_ID) {
  const token = signSessionToken({ userId, email: userId });
  if (method === "GET") {
    return new Request(
      `http://localhost/api/journey/user-data?problemId=${encodeURIComponent(problemId)}`,
      {
        method: "GET",
        headers: { authorization: `Bearer ${token}` },
      }
    );
  }
  return new Request("http://localhost/api/journey/user-data", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

test.after(() => {
  delete globalThis.__novaChatRouteTestDb;
  delete globalThis.__novaPrismaMock;
});

test("GET reports persistedPhases.design=false when DB document has no Design phase despite default merge", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  setupTestEnv({
    user_journeys: [
      {
        userId,
        problemId: DEFAULT_PROBLEM_ID,
        currentPhase: 3,
        status: "in_progress",
        phases: {
          discover: { completed: true, score: 100 },
          research: { sources: ["Interview 1"], answers: { q1: "ans" } },
        },
      },
    ],
  });

  const res = await GET(makeRequest("GET", userId));
  assert.equal(res.status, 200);
  const json = await res.json();

  assert.equal(json.exists, true);
  assert.ok(json.phases.design, "default phases.design should still be returned for existing consumers");
  assert.equal(json.persistedPhases.discover, true);
  assert.equal(json.persistedPhases.research, true);
  assert.equal(json.persistedPhases.design, false);
});

test("GET reports persistedPhases.design=false when journey document does not exist", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  setupTestEnv({ user_journeys: [] });

  const res = await GET(makeRequest("GET", userId));
  assert.equal(res.status, 200);
  const json = await res.json();

  assert.equal(json.exists, false);
  assert.ok(json.phases.design);
  assert.equal(json.persistedPhases.design, false);
});

test("GET reports persistedPhases.design=true when Design phase is genuinely persisted", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  setupTestEnv({
    user_journeys: [
      {
        userId,
        problemId: DEFAULT_PROBLEM_ID,
        currentPhase: 3,
        status: "in_progress",
        phases: {
          design: {
            productGoal: "Authoritative DB goal",
            selectedUsers: ["End Consumers"],
          },
        },
      },
    ],
  });

  const res = await GET(makeRequest("GET", userId));
  assert.equal(res.status, 200);
  const json = await res.json();

  assert.equal(json.persistedPhases.design, true);
  assert.equal(json.phases.design.productGoal, "Authoritative DB goal");
});

test("Plan update to an existing journey document triggers BuildOS preparation", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  const db = setupTestEnv({
    user_journeys: [
      {
        userId,
        problemId: DEFAULT_PROBLEM_ID,
        currentPhase: 4,
        status: "in_progress",
        phases: {
          discover: { completed: true },
          research: { sources: ["Field study"] },
          design: { productGoal: "Build planner", selectedUsers: ["Students"], v1Features: ["Tasks"] },
        },
      },
    ],
  });

  const res = await POST(
    makeRequest("POST", userId, {
      problemId: DEFAULT_PROBLEM_ID,
      phase: "plan",
      currentPhase: 5,
      data: {
        modules: [{ name: "Core Planner" }],
        techDecisions: { frontend: "Next.js" },
      },
    })
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.success, true);
  assert.equal(json.upserted, false);

  const prepDocs = db.collection("nova_plan_preparation").documents;
  assert.equal(prepDocs.length, 1);
  assert.equal(prepDocs[0].userId, userId);
  assert.equal(prepDocs[0].problemId, DEFAULT_PROBLEM_ID);
});

test("Plan upsert inserting a new journey document also triggers BuildOS preparation", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  const db = setupTestEnv({
    user_journeys: [],
  });

  const res = await POST(
    makeRequest("POST", userId, {
      problemId: DEFAULT_PROBLEM_ID,
      phase: "plan",
      currentPhase: 5,
      data: {
        modules: [{ name: "New Upserted Module" }],
        techDecisions: { backend: "MongoDB" },
      },
    })
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.success, true);
  assert.equal(json.upserted, true);

  const prepDocs = db.collection("nova_plan_preparation").documents;
  assert.equal(prepDocs.length, 1);
  assert.equal(prepDocs[0].userId, userId);
  assert.equal(prepDocs[0].problemId, DEFAULT_PROBLEM_ID);
});

test("Failed Plan write (unacknowledged / zero matched & upserted) does not trigger BuildOS preparation", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  const db = setupTestEnv(
    { user_journeys: [] },
    {
      updateOneOverride: async () => ({
        acknowledged: false,
        matchedCount: 0,
        modifiedCount: 0,
        upsertedCount: 0,
      }),
    }
  );

  const res = await POST(
    makeRequest("POST", userId, {
      problemId: DEFAULT_PROBLEM_ID,
      phase: "plan",
      currentPhase: 5,
      data: {
        modules: [{ name: "Should Not Prepare" }],
      },
    })
  );
  assert.equal(res.status, 500);
  const json = await res.json();
  assert.equal(json.success, false);
  assert.equal(db.collection("nova_plan_preparation").documents.length, 0);
});

test("Failed Plan write (database exception) does not trigger BuildOS preparation", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  const db = setupTestEnv(
    { user_journeys: [] },
    {
      updateOneOverride: async () => {
        throw new Error("Mongo write failed");
      },
    }
  );

  const res = await POST(
    makeRequest("POST", userId, {
      problemId: DEFAULT_PROBLEM_ID,
      phase: "plan",
      currentPhase: 5,
      data: {
        modules: [{ name: "Should Not Prepare" }],
      },
    })
  );
  assert.equal(res.status, 500);
  assert.equal(db.collection("nova_plan_preparation").documents.length, 0);
});

test("Unrelated Design write does not trigger BuildOS preparation", async () => {
  const userId = `user-${crypto.randomUUID()}@example.test`;
  const db = setupTestEnv({ user_journeys: [] });

  const res = await POST(
    makeRequest("POST", userId, {
      problemId: DEFAULT_PROBLEM_ID,
      phase: "design",
      currentPhase: 4,
      data: {
        productGoal: "Just design",
      },
    })
  );
  assert.equal(res.status, 200);
  assert.equal(db.collection("nova_plan_preparation").documents.length, 0);
});

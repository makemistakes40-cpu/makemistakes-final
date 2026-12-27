import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";

const [{ POST: forgot }, { POST: reset }, { EmailService }, { EmailTemplates }] =
  await Promise.all([
    import("../../src/app/api/auth/forgot-password/route.ts"),
    import("../../src/app/api/auth/reset-password/route.ts"),
    import("../../backend/services/email.service.ts"),
    import("../../backend/templates/emailTemplates.ts"),
  ]);

const EMAIL = "asha@example.test";
const NEW_PASSWORD = "Brand-new-1";
const post = (body) => ({ json: async () => body });

function matches(doc, filter) {
  return Object.entries(filter).every(([key, want]) => {
    const value = doc[key];
    if (want === null || typeof want !== "object") return value === want;
    return Object.entries(want).every(([op, x]) => {
      if (op === "$lte") return value <= x;
      if (op === "$lt") return value < x;
      if (op === "$gt") return value > x;
      if (op === "$type") return typeof value === x;
      throw new Error(`unsupported ${op}`);
    });
  });
}

/** A tiny stand-in for the reset collection, with MongoDB's duplicate-key rule. */
function setup({ user = { role: "student" }, deliver = true } = {}) {
  const docs = new Map();
  const sent = [];
  const passwords = [];
  const find = (filter) => {
    const doc = docs.get(filter._id);
    return doc && matches(doc, filter) ? doc : null;
  };
  globalThis.__novaChatRouteTestDb = {
    collection(name) {
      assert.equal(name, "password_resets");
      return {
        createIndex: async () => {},
        findOne: async (filter) => {
          const doc = find(filter);
          return doc && { ...doc };
        },
        async updateOne(filter, { $set }, options) {
          const doc = find(filter);
          if (doc) return void Object.assign(doc, $set);
          if (!options?.upsert) return;
          if (docs.has(filter._id)) throw Object.assign(new Error("dup"), { code: 11000 });
          docs.set(filter._id, { _id: filter._id, ...$set });
        },
        async findOneAndUpdate(filter, { $inc }) {
          const doc = find(filter);
          if (!doc) return null;
          for (const [key, by] of Object.entries($inc)) doc[key] += by;
          return { ...doc };
        },
        async deleteOne(filter) {
          return { deletedCount: find(filter) && docs.delete(filter._id) ? 1 : 0 };
        },
      };
    },
  };
  globalThis.__novaPrismaMock = {
    user: {
      findUnique: async () => user,
      async update({ where, data }) {
        passwords.push({ email: where.email, hash: data.passwordHash });
        return user;
      },
    },
  };
  EmailService.sendPasswordResetCode = async (email, code) => {
    if (!deliver) throw new Error("down");
    sent.push({ email, code });
    return { success: true };
  };
  return { docs, sent, passwords };
}

const wrong = (code) => (code === "111111" ? "222222" : "111111");

test("the emailed code sets a new password and works only once", async () => {
  const { docs, sent, passwords } = setup({ user: { role: "recruiter" } });
  assert.equal((await forgot(post({ email: ` ${EMAIL.toUpperCase()} ` }))).status, 200);
  assert.equal(sent[0].email, EMAIL);
  assert.equal(JSON.stringify([...docs.values()]).includes(sent[0].code), false, "code is hashed");

  const body = { email: EMAIL, code: sent[0].code, password: NEW_PASSWORD };
  const res = await reset(post(body));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).role, "recruiter");
  assert.equal(await bcrypt.compare(NEW_PASSWORD, passwords[0].hash), true);

  assert.equal((await reset(post(body))).status, 400);
  assert.equal(passwords.length, 1);
});

test("an unknown email gets the same answer but no email", async () => {
  const known = setup();
  const knownBody = await (await forgot(post({ email: EMAIL }))).json();
  const unknown = setup({ user: null });
  const res = await forgot(post({ email: "nobody@example.test" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), knownBody);
  assert.equal(known.sent.length, 1);
  assert.equal(unknown.sent.length, 0);
  assert.equal((await forgot(post({ email: "nobody@example.test" }))).status, 429);
});

test("five wrong guesses lock the code", async () => {
  const { sent, passwords } = setup();
  await forgot(post({ email: EMAIL }));
  const code = sent[0].code;
  for (let i = 0; i < 5; i += 1) {
    const res = await reset(post({ email: EMAIL, code: wrong(code), password: NEW_PASSWORD }));
    assert.equal(res.status, 400);
  }
  assert.equal((await reset(post({ email: EMAIL, code, password: NEW_PASSWORD }))).status, 400);
  assert.equal(passwords.length, 0);
});

test("an expired code is refused", async () => {
  const { docs, sent, passwords } = setup();
  await forgot(post({ email: EMAIL }));
  docs.get(EMAIL).expiresAt = new Date(Date.now() - 1);
  const res = await reset(post({ email: EMAIL, code: sent[0].code, password: NEW_PASSWORD }));
  assert.equal(res.status, 400);
  assert.equal(passwords.length, 0);
});

test("a short password is refused without using up the code", async () => {
  const { sent, passwords } = setup();
  await forgot(post({ email: EMAIL }));
  const code = sent[0].code;
  for (let i = 0; i < 6; i += 1) {
    assert.equal((await reset(post({ email: EMAIL, code, password: "short" }))).status, 400);
  }
  assert.equal((await reset(post({ email: EMAIL, code, password: NEW_PASSWORD }))).status, 200);
  assert.equal(passwords.length, 1);
});

test("requests are limited, also when two arrive together", async () => {
  const { docs, sent } = setup();
  const statuses = await Promise.all([
    forgot(post({ email: EMAIL })).then((r) => r.status),
    forgot(post({ email: EMAIL })).then((r) => r.status),
  ]);
  assert.deepEqual(statuses.sort(), [200, 429]);
  assert.equal(sent.length, 1);

  for (let i = 0; i < 4; i += 1) {
    docs.get(EMAIL).lastSentAt = new Date(Date.now() - 61_000);
    assert.equal((await forgot(post({ email: EMAIL }))).status, 200);
  }
  docs.get(EMAIL).lastSentAt = new Date(Date.now() - 61_000);
  assert.equal((await forgot(post({ email: EMAIL }))).status, 429, "sixth request in an hour");
});

test("a failed email is reported and can be retried at once", async () => {
  setup({ deliver: false });
  assert.equal((await forgot(post({ email: EMAIL }))).status, 503);
  EmailService.sendPasswordResetCode = async () => ({ success: true });
  assert.equal((await forgot(post({ email: EMAIL }))).status, 200);
});

test("bad input is refused", async () => {
  setup();
  assert.equal((await forgot(post({ email: { $gt: "" } }))).status, 400);
  assert.equal((await forgot(post(null))).status, 400);
  assert.equal(
    (await reset(post({ email: EMAIL, code: { $gt: "" }, password: NEW_PASSWORD }))).status,
    400
  );
});

test("the email shows the code and carries no link", () => {
  const { html, text } = EmailTemplates.getPasswordResetTemplate({ code: "482913" });
  assert.match(html, /482913/);
  assert.match(text, /482913/);
  assert.equal(/href=/.test(html), false);
});

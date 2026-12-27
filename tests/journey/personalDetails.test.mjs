import assert from "node:assert/strict";
import test from "node:test";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "personal-details-test-secret-0123456789";
process.env.DATABASE_URL = "mongodb://personal-details-test.invalid/test";

const [{ GET, POST }, { signSessionToken }, { validatePersonalDetails }] = await Promise.all([
  import("../../src/app/api/account/personal-details/route.ts"),
  import("../../src/lib/authSession.ts"),
  import("../../src/lib/personalDetails.ts"),
]);

const VALID = {
  fullName: "  Asha   Rao ",
  phone: "+91 98765 43210",
  status: "student",
  college: "Test College",
  graduationYear: "2027",
  city: "Hyderabad",
};

function request(method, token, body) {
  const headers = new Headers({ "content-type": "application/json" });
  if (token) headers.set("cookie", `makemistakes_session=${token}`);
  return new Request("https://makemistakes.in/api/account/personal-details", {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function setup({ profile = null, failProfileWrite = false } = {}) {
  const user = { id: "user-1", email: "asha@example.test", name: "Asha", onboardingCompleted: false };
  const profileWrites = [];
  globalThis.__novaPrismaMock = {
    user: {
      findUnique: async ({ where }) => (where.id === user.id ? { ...user } : null),
      update: async ({ data }) => Object.assign(user, data),
    },
  };
  globalThis.__novaChatRouteTestDb = {
    collection(name) {
      assert.equal(name, "user_profiles");
      return {
        findOne: async () => profile,
        async updateOne(filter, update, options) {
          if (failProfileWrite) throw new Error("write failed");
          profileWrites.push({ filter, update, options });
        },
      };
    },
  };
  const token = signSessionToken({ userId: user.id, email: user.email, role: "student" });
  return { user, profileWrites, token };
}

test("personal details need a signed-in account", async () => {
  setup();
  assert.equal((await GET(request("GET"))).status, 401);
  assert.equal((await POST(request("POST", null, VALID))).status, 401);
});

test("saving valid details stores them and marks the account as set up", async () => {
  const { user, profileWrites, token } = setup();
  const res = await POST(request("POST", token, VALID));
  assert.equal(res.status, 200);
  assert.equal(user.onboardingCompleted, true);
  assert.equal(user.name, "Asha Rao");
  assert.equal(profileWrites.length, 1);
  const { $set } = profileWrites[0].update;
  assert.equal($set.phone, "9876543210");
  assert.equal($set.college, "Test College");
  assert.equal($set.graduationYear, 2027);
  assert.equal($set.location, "Hyderabad");
  assert.equal("bio" in $set, false, "fields owned by Settings are left alone");
});

test("invalid details are rejected and the account is not marked as set up", async () => {
  const { user, profileWrites, token } = setup();
  const res = await POST(request("POST", token, { ...VALID, phone: "12345", college: "" }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.deepEqual(Object.keys(body.fields).sort(), ["college", "phone"]);
  assert.equal(user.onboardingCompleted, false);
  assert.equal(profileWrites.length, 0);
});

test("a failed save never marks the account as set up", async () => {
  const { user, token } = setup({ failProfileWrite: true });
  const res = await POST(request("POST", token, VALID));
  assert.equal(res.status, 500);
  assert.equal(user.onboardingCompleted, false);
});

test("the form is prefilled from what is already known", async () => {
  const { token } = setup({ profile: { phone: "9876543210", whoAreYouRole: "Fresher" } });
  const body = await (await GET(request("GET", token))).json();
  assert.equal(body.details.fullName, "Asha");
  assert.equal(body.details.status, "fresher");
});

test("college and graduation year are only asked of students and freshers", () => {
  const working = { fullName: "Asha Rao", phone: "9876543210", status: "working", city: "Pune" };
  assert.deepEqual(validatePersonalDetails(working).errors, {});
  assert.deepEqual(Object.keys(validatePersonalDetails({ ...working, status: "fresher" }).errors), [
    "college",
    "graduationYear",
  ]);
  assert.ok(validatePersonalDetails({ ...VALID, graduationYear: "1200" }, 2026).errors.graduationYear);
});

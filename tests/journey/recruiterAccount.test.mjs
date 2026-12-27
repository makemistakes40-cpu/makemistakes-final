import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import { installMemoryMongo } from "../nova/routeFixtures/memoryMongo.mjs";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "recruiter-account-test-secret-0123456789";

const [{ POST: signup }, { POST: login }, { isCompanyEmail }, { saveRecruiterProfile }] =
  await Promise.all([
    import("../../src/app/api/auth/signup/route.ts"),
    import("../../src/app/api/auth/login/route.ts"),
    import("../../src/lib/recruiterAccount.ts"),
    import("../../src/lib/recruiterProfile.ts"),
  ]);

const PASSWORD = "Testing-123";
const RECRUITER = {
  role: "recruiter",
  fullName: "Ravi Kumar",
  email: "ravi@acme.example",
  password: PASSWORD,
  company: "Acme",
  designation: "Talent lead",
  phone: "+91 98765 43210",
  acceptedTerms: true,
};

const post = (body) => ({ json: async () => body });

function mockDb({ user = null } = {}) {
  installMemoryMongo();
  const pending = [];
  globalThis.__novaPrismaMock = {
    user: { findUnique: async () => user },
    emailVerification: {
      findUnique: async () => null,
      create: async ({ data }) => pending.push(data),
    },
  };
  return pending;
}

test("only addresses on a company domain count as company emails", () => {
  for (const email of ["a@acme.com", "a@hr.acme.co.in", "A@Startup.IO", "a@outlookgroup.com"]) {
    assert.equal(isCompanyEmail(email), true, email);
  }
  for (const email of [
    "a@gmail.com",
    " A@GMAIL.COM ",
    "a@yahoo.co.in",
    "a@outlook.com",
    "a@hotmail.co.uk",
    "a@rediffmail.com",
    "a@icloud.com",
    "a@mailinator.com",
    "a@b@acme.com",
    "a@gmail.com.",
    "a@localhost",
    "",
    null,
  ]) {
    assert.equal(isCompanyEmail(email), false, String(email));
  }
});

test("recruiter sign-up refuses a personal email", async () => {
  const pending = mockDb();
  const res = await signup(post({ ...RECRUITER, email: "ravi@gmail.com" }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /company email/);
  assert.equal(pending.length, 0);
});

test("recruiter sign-up keeps the company details", async () => {
  const pending = mockDb();
  assert.equal((await signup(post(RECRUITER))).status, 200);
  assert.equal(pending[0].pendingRole, "recruiter");
  assert.equal(pending[0].pendingCompany, "Acme");
  assert.equal(pending[0].pendingDesignation, "Talent lead");
  assert.equal(pending[0].pendingPhone, "+91 98765 43210");
});

test("student sign-up still accepts a personal email", async () => {
  const pending = mockDb();
  const res = await signup(
    post({ role: "student", fullName: "Asha Rao", email: "asha@gmail.com", password: PASSWORD, acceptedTerms: true })
  );
  assert.equal(res.status, 200);
  assert.equal(pending[0].pendingRole, "student");
  assert.equal(pending[0].pendingCompany, null);
});

test("each login page accepts only its own accounts", async () => {
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const attempt = async (role, portal, password = PASSWORD) => {
    mockDb({ user: { id: "u1", email: "x@acme.example", role, name: "X", passwordHash } });
    return login(post({ email: "x@acme.example", password, portal }));
  };
  assert.equal((await attempt("recruiter", "recruiter")).status, 200);
  assert.equal((await attempt("student", undefined)).status, 200);
  assert.equal((await attempt("student", "recruiter")).status, 403);
  assert.equal((await attempt("recruiter", undefined)).status, 403);
  // A wrong password must not reveal which kind of account this is.
  assert.equal((await attempt("student", "recruiter", "wrong-password")).status, 401);
});

test("recruiter login refuses a personal email", async () => {
  mockDb();
  const res = await login(post({ email: "x@gmail.com", password: PASSWORD, portal: "recruiter" }));
  assert.equal(res.status, 400);
});

test("company details are saved to the recruiter's profile", async () => {
  const writes = [];
  globalThis.__novaChatRouteTestDb = {
    collection: () => ({ updateOne: async (...args) => writes.push(args) }),
  };
  await saveRecruiterProfile("Ravi@acme.example", { name: "Ravi", company: "Acme" });
  assert.deepEqual(writes[0][0], { userId: "ravi@acme.example" });
  assert.equal(writes[0][1].$set.company, "Acme");
});

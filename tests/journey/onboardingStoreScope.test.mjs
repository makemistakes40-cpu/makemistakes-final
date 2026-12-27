import assert from "node:assert/strict";
import test from "node:test";

class MemoryStorage {
  #items = new Map();
  getItem(key) { return this.#items.has(key) ? this.#items.get(key) : null; }
  setItem(key, value) { this.#items.set(key, String(value)); }
  removeItem(key) { this.#items.delete(key); }
  clear() { this.#items.clear(); }
}

globalThis.localStorage = new MemoryStorage();
globalThis.window = { localStorage: globalThis.localStorage, addEventListener() {} };

const { getOnboardingProfile, saveOnboardingProfile, resolvePostAuthPath } = await import(
  "../../src/lib/onboardingStore.ts"
);

test("a second account on the same browser is not treated as already set up", async () => {
  localStorage.setItem("user_email", "first@example.test");
  saveOnboardingProfile({ onboardingCompleted: true }, "first@example.test");
  assert.equal(getOnboardingProfile("first@example.test").onboardingCompleted, true);

  localStorage.setItem("user_email", "second@example.test");
  assert.equal(getOnboardingProfile().onboardingCompleted, false);

  globalThis.fetch = async () =>
    Response.json({ email: "second@example.test", onboardingCompleted: false });
  assert.equal(await resolvePostAuthPath("second@example.test"), "/auth/profile");
});

test("an account that is already set up goes to the plans", async () => {
  globalThis.fetch = async () =>
    Response.json({ email: "third@example.test", onboardingCompleted: true });
  assert.equal(
    await resolvePostAuthPath("third@example.test"),
    "/auth/plan?returnTo=%2Fdashboard"
  );
});

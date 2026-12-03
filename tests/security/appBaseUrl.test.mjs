import assert from "node:assert/strict";
import test from "node:test";
import { resolveAppBaseUrl } from "../../src/lib/security/appBaseUrl.ts";

function withEnv(vars, fn) {
  const previous = {};
  for (const key of Object.keys(vars)) {
    previous[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (previous[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous[key];
      }
    }
  }
}

test("resolveAppBaseUrl uses explicit NEXT_PUBLIC_APP_URL or APP_URL when configured", () => {
  withEnv(
    {
      NEXT_PUBLIC_APP_URL: "https://makemistakes.in/",
      APP_URL: "https://other.example.com",
    },
    () => {
      const req = new Request("http://localhost:3000/api/github/connect");
      assert.equal(resolveAppBaseUrl(req), "https://makemistakes.in");
    }
  );
});

test("resolveAppBaseUrl resolves makemistakes.in from forwarded headers when env vars are unset", () => {
  withEnv(
    {
      NEXT_PUBLIC_APP_URL: undefined,
      APP_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: undefined,
      VERCEL_URL: undefined,
    },
    () => {
      const req = new Request("http://localhost:3000/api/github/connect?problemId=P000001", {
        headers: {
          "x-forwarded-host": "makemistakes.in",
          "x-forwarded-proto": "https",
        },
      });
      assert.equal(resolveAppBaseUrl(req), "https://makemistakes.in");

      const wwwReq = new Request("https://www.makemistakes.in/api/github/callback", {
        headers: {
          host: "www.makemistakes.in",
          "x-forwarded-proto": "https",
        },
      });
      assert.equal(resolveAppBaseUrl(wwwReq), "https://www.makemistakes.in");
    }
  );
});

test("resolveAppBaseUrl rejects untrusted spoofed Host headers and falls back safely", () => {
  withEnv(
    {
      NEXT_PUBLIC_APP_URL: undefined,
      APP_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: "makemistakes.in",
      VERCEL_URL: undefined,
    },
    () => {
      const req = new Request("http://localhost:3000/api/github/connect", {
        headers: {
          "x-forwarded-host": "evil-attacker.example.com",
          "x-forwarded-proto": "https",
        },
      });
      assert.equal(resolveAppBaseUrl(req), "https://makemistakes.in");
    }
  );
});

test("resolveAppBaseUrl supports localhost in local dev", () => {
  withEnv(
    {
      NEXT_PUBLIC_APP_URL: undefined,
      APP_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: undefined,
      VERCEL_URL: undefined,
      VERCEL: undefined,
      NODE_ENV: "development",
    },
    () => {
      const req = new Request("http://localhost:3000/api/github/connect", {
        headers: { host: "localhost:3000" },
      });
      assert.equal(resolveAppBaseUrl(req), "http://localhost:3000");
    }
  );
});

test("resolveAppBaseUrl never falls back to localhost in production/Vercel runtimes", () => {
  withEnv(
    {
      NEXT_PUBLIC_APP_URL: undefined,
      APP_URL: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: undefined,
      VERCEL_URL: undefined,
      VERCEL: "1",
      NODE_ENV: "production",
    },
    () => {
      const proxiedReq = new Request("http://localhost:3000/api/github/connect", {
        headers: { host: "localhost:3000" },
      });
      assert.equal(resolveAppBaseUrl(proxiedReq), "https://makemistakes.in");
      assert.equal(resolveAppBaseUrl(), "https://makemistakes.in");
    }
  );
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

// The start-up script uses dns.js and the app itself uses dns.ts.
for (const file of ["dns.js", "dns.ts"]) test(`${file}: the chosen lookup servers also reach dns.promises when it was loaded first`, () => {
  // A separate process, because load order is what matters. Nothing is looked up.
  const code = `
    const early = require("dns/promises");
    require("./src/lib/${file}").initDns();
    process.stdout.write(JSON.stringify([early.getServers(), require("dns").getServers()]));
  `;
  const env = { ...process.env, NODE_ENV: "development", DNS_SERVERS: "192.0.2.1", DISABLE_CUSTOM_DNS: "", DNS_FALLBACK: "" };
  const servers = JSON.parse(execFileSync(process.execPath, ["-e", code], { env, encoding: "utf8" }));
  assert.deepEqual(servers, [["192.0.2.1"], ["192.0.2.1"]]);
});

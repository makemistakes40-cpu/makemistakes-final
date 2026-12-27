import { test } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_ACCESS_SECRET = "live-link-test-secret-0123456789-abcdef";
const { checkLiveLink, isPublicAddress, parseLiveUrl, projectCode } = await import("../../src/lib/liveLink.ts");

const CODE = projectCode("student@example.com", "P000001");
const html = (extra = {}) => ({ status: 200, type: "text/html; charset=utf-8", body: "<h1>Hi</h1>", ...extra });
const site = (pages) => async (url) => {
  const page = pages[url.href];
  if (!page) return html({ status: 404, url: url.href });
  if (page instanceof Error) throw page;
  return { url: url.href, ...page };
};

test("each student and project has its own code", () => {
  assert.match(CODE, /^makemistakes-[0-9a-f]{24}$/);
  assert.equal(CODE, projectCode("Student@example.com ", "P000001"));
  assert.notEqual(CODE, projectCode("other@example.com", "P000001"));
  assert.notEqual(CODE, projectCode("student@example.com", "P000003"));
});

test("only public https websites are accepted", () => {
  assert.equal(parseLiveUrl("my-app.vercel.app")?.href, "https://my-app.vercel.app/");
  for (const bad of [
    "", null, "http://my-app.com", "https://localhost", "https://127.0.0.1", "https://[::1]/", "https://2130706433",
    "https://my-app.com:8443", "https://user:pw@my-app.com", "javascript:alert(1)", "file:///etc/passwd",
  ]) {
    assert.equal(parseLiveUrl(bad), null, String(bad));
  }
});

test("addresses inside a private network are refused", () => {
  for (const ip of [
    "10.0.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:10.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "2002:a00:1::", "2001:db8::1",
  ]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["76.76.21.21", "172.32.0.1", "::ffff:76.76.21.21", "2606:4700::1111", "2001:4860:4860::8888"]) {
    assert.equal(isPublicAddress(ip), true, ip);
  }
});

test("a site is confirmed only when it serves this student's own code", async () => {
  const home = "https://my-app.vercel.app/";
  const check = (body, extra) =>
    checkLiveLink(home, CODE, site({ [home]: html(), [`${home}makemistakes.txt`]: { status: 200, type: "text/plain", body, ...extra } }));
  assert.deepEqual([(await check(`${CODE}\n`)).opens, (await check(`${CODE}\n`)).owned], [true, true]);
  assert.equal((await check(projectCode("other@example.com", "P000001"))).owned, false);
  // Many sites answer every address with the same page.
  assert.equal((await check("<h1>Hi</h1>")).owned, false);
  assert.equal((await check(CODE, { status: 404 })).owned, false);
});

test("a project in a folder of a shared address can be confirmed too", async () => {
  const home = "https://someone.github.io/my-app";
  const result = await checkLiveLink(home, CODE, site({
    [home]: html(),
    [`${home}/makemistakes.txt`]: { status: 200, type: "text/plain", body: CODE },
  }));
  assert.equal(result.owned, true);
});

test("a site that doesn't open says why", async () => {
  const home = "https://my-app.vercel.app/";
  const message = async (page) => {
    const result = await checkLiveLink(home, CODE, site({ [home]: page }));
    assert.equal(result.opens, false);
    return result.message;
  };
  assert.match(await message(html({ status: 401 })), /Deployment Protection/);
  assert.match(await message(html({ status: 500 })), /error 500/);
  assert.match(await message({ status: 200, type: "text/plain", body: "x" }), /not a website/);
  assert.match(await message(new Error("getaddrinfo ENOTFOUND")), /couldn't open/);
  assert.match((await checkLiveLink("nonsense", CODE)).message, /full public link/);
});

test("the real opener refuses a name that leads to this computer", async () => {
  // localtest.me-style names resolve to 127.0.0.1; without a network the name simply doesn't open.
  const result = await checkLiveLink("https://localtest.me", CODE);
  assert.equal(result.opens, false);
});

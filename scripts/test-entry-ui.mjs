import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { roomApi } from "../multiplayer/api.js";

const [html, app, css] = await Promise.all([
  readFile(new URL("../multiplayer/index.html", import.meta.url), "utf8"),
  readFile(new URL("../multiplayer/app.js", import.meta.url), "utf8"),
  readFile(new URL("../multiplayer/entry.css", import.meta.url), "utf8"),
]);

assert.match(html, /href="\.\/entry\.css"/);
assert.match(html, /class="teacher-header-link"/);
assert.match(app, /data-action="choose-student"/);
assert.match(app, /Google로 교사 로그인/);
assert.match(app, /로그인 상태 다시 확인/);
assert.match(app, /class="entry-secondary teacher-entry" type="button" data-action="choose-teacher"/);
assert.match(app, /state\.teacherSession\?\.configured !== true/);
assert.match(css, /\.teacher-entry:focus-visible/);

// The static host must forward both teacher and student intent to the session-owning Worker.
const redirect = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
for (const hostname of ["middle-grammar.vercel.app", "namkicheol.github.io"]) {
for (const search of ["?teacher=1&room=123456", "?join=1&room=654321"]) {
  const urls = [];
  vm.runInNewContext(redirect, {
    location: { hostname, pathname: hostname === "namkicheol.github.io" ? "/middle-grammar/multiplayer/" : "/multiplayer/", search, hash: "#test", replace: url => urls.push(url) },
  });
  assert.deepEqual(urls, ["https://middle-grammar-multiplayer.obangti.workers.dev/multiplayer/" + search + "#test"]);
}
}
for (const hostname of ["middle-grammar-multiplayer.obangti.workers.dev", "localhost"]) {
  vm.runInNewContext(redirect, {
    location: { hostname, replace: () => assert.fail("Unexpected redirect") },
  });
}

globalThis.window = { location: { hostname: "example.test" } };
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/auth/session");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ authenticated: false, configured: true });
  };
  assert.deepEqual(await roomApi.getTeacherSession(), { authenticated: false, configured: true });

  globalThis.fetch = async () => Response.json({ authenticated: false, configured: false });
  assert.deepEqual(await roomApi.getTeacherSession(), { authenticated: false, configured: false });

  globalThis.fetch = async () => new Response("<html>wrong host</html>", { headers: { "Content-Type": "text/html" } });
  await assert.rejects(roomApi.getTeacherSession(), { code: "INVALID_AUTH_RESPONSE" });

  globalThis.fetch = async () => new Response("not found", { status: 404 });
  await assert.rejects(roomApi.getTeacherSession(), { status: 404 });

  globalThis.fetch = async () => Response.json({ authenticated: false, configured: true });
  assert.equal((await roomApi.getTeacherSession()).configured, true, "retry recovers after a failure");
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.window;
}

console.log("entry UI and teacher session contract: ok");

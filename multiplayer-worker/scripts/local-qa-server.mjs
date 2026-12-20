/** Local-only QA runtime, avoiding Wrangler's dev proxy. No remote bindings. */
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workerDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const assetDir = resolve(workerDir, "../multiplayer");
const tmp = await mkdtemp(join(tmpdir(), "mg-local-qa-"));
const bundle = join(tmp, "worker.mjs");
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
};

const assetService = async (request) => {
  const path = resolve(assetDir, "." + decodeURIComponent(new URL(request.url).pathname));
  if (path !== assetDir && !path.startsWith(assetDir + "/")) return new Response("Not found", { status: 404 });
  try {
    return new Response(await readFile(path), { headers: {
      "Content-Type": mime[extname(path)] || "application/octet-stream",
      "Cache-Control": "no-store",
    } });
  } catch { return new Response("Not found", { status: 404 }); }
};

await build({
  entryPoints: [join(workerDir, "src/index.ts")], outfile: bundle,
  bundle: true, format: "esm", platform: "browser", target: "es2022",
  external: ["cloudflare:*", "node:*"],
});
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port: Number(process.env.MG_QA_PORT || 8787),
  workers: [{ name: "grammar-local", modules: true, script: await readFile(bundle, "utf8"),
  compatibilityDate: "2026-09-05",
  bindings: {
    ENVIRONMENT: "development", TEACHER_SIGNUP_MODE: "open",
    STUDENT_RECORD_RETENTION: "session",
  },
  serviceBindings: { ASSETS: assetService },
  durableObjects: {
    ROOMS: { className: "GameRoom", useSQLite: true },
    PICTURE_WORD_ROOMS: { className: "PictureWordRoom", useSQLite: true },
  },
  d1Databases: { REPORTS: "qa-local-reports" },
  }],
}));
const db = await mf.getD1Database("REPORTS");
for (const name of (await readdir(join(workerDir, "migrations"))).filter(n => n.endsWith(".sql")).sort()) {
  const sql = await readFile(join(workerDir, "migrations", name), "utf8");
  for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) {
    await db.prepare(statement).run();
  }
}
console.log("QA Miniflare Worker ready:", String(await mf.ready));
await new Promise(resolve => {
  process.once("SIGINT", resolve);
  process.once("SIGTERM", resolve);
});
await mf.dispose();
await rm(tmp, { recursive: true, force: true });

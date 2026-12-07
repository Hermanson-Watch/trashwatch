import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { test } from "node:test";

const require = createRequire(new URL("../../p0-local/package.json", import.meta.url));
const { build } = require("esbuild");

test("Free-Vorprüfung: getrenntes Hosting-Paket, Assets und Worker-Größe", async () => {
  const temp = await mkdtemp(join(tmpdir(), "trashwatch-free-"));
  const out = join(temp, "beta");
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL("./prepare.mjs", import.meta.url)), out]);
    const cloud = await readFile(join(out, "wrangler.toml"), "utf8");
    assert.match(cloud, /^workers_dev = false$/m);
    assert.match(cloud, /^preview_urls = false$/m);
    assert.match(cloud, /^run_worker_first = true$/m);
    assert.match(cloud, /^simple = \{ limit = 5, period = 60 \}$/m);
    assert.doesNotMatch(cloud, /^\s*(routes?|account_id|services|usage_model)\s*=/m);
    const files = (await readdir(join(out, "web"))).sort();
    assert.deepEqual(files, ["_headers", "app.mjs", "authority-municipalities.mjs", "authority-regions.mjs",
      "authority.mjs", "browser-config.mjs", "index.html", "p0-client.mjs", "p0-photo.mjs", "p0-sdk.mjs", "trashwatch.css"]);
    assert.ok(files.length <= 20_000);
    const sizes = await Promise.all(files.map(name => stat(join(out, "web", name)).then(file => file.size)));
    assert.ok(Math.max(...sizes) <= 25 * 1024 ** 2);
    const css = await readFile(join(out, "web", "trashwatch.css"));
    assert.deepEqual(css, await readFile(new URL("../../trashwatch.css", import.meta.url)));
    const publicFiles = await Promise.all(files.map(name => readFile(join(out, "web", name), "utf8")));
    assert.doesNotMatch(publicFiles.join("\n"), /\bsb_secret_[\w-]{12,}\b|\bBETA_PASSWORD_KEY\b|\bGEOAPIFY_API_KEY\b/);
    const bundle = await build({ entryPoints: [join(out, "worker.mjs")], bundle: true,
      format: "esm", platform: "browser", write: false });
    const worker = bundle.outputFiles[0].contents;
    assert.ok(worker.byteLength <= 64 * 1024 ** 2);
    const gzipped = gzipSync(worker).byteLength;
    console.log("Assets:", files.length, "· Größtes Asset:", Math.max(...sizes), "Bytes · Worker:", worker.byteLength, "Bytes · gzip:", gzipped, "Bytes");
  } finally {
    await rm(temp, { recursive:true, force:true });
  }
});

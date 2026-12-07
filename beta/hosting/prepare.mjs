import { execFileSync } from "node:child_process";
import { copyFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.argv.length !== 3) throw new Error("Usage: node beta/hosting/prepare.mjs NEW_OUTPUT_DIRECTORY");
const output = resolve(process.argv[2]);
const build = fileURLToPath(new URL("../build.mjs", import.meta.url));
execFileSync(process.execPath, [build, output], { stdio: "inherit" });

for (const name of ["worker.mjs", "credentials.mjs", "wrangler.toml", "_headers"]) {
  const target = name === "_headers" ? join(output, "web", name) : join(output, name);
  await copyFile(new URL(name, import.meta.url), target);
}

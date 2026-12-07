import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRef = "pzwdavhjpwhqbzavutyc";
const hostedOrigin = "https://beta.trashwatch.workers.dev";
const [output, origin, ...extra] = process.argv.slice(2);
if (!output || origin !== hostedOrigin || extra.length) {
  throw new Error("Usage: node beta/hosting/prepare-hosted-e2e.mjs NEW_OUTPUT_DIRECTORY " + hostedOrigin);
}
const target = resolve(output);
const prepare = fileURLToPath(new URL("./prepare.mjs", import.meta.url));
execFileSync(process.execPath, [prepare, target], { stdio: "inherit" });

const config = join(target, "wrangler.toml");
const existing = await readFile(config, "utf8");
const requiredLines = [
  'name = "beta"', 'workers_dev = false', 'preview_urls = false', 'run_worker_first = true',
  'BETA_APP_ORIGIN = "' + hostedOrigin + '"', 'BETA_PROJECT_REF = "' + projectRef + '"',
  'SUPABASE_URL = "https://' + projectRef + '.supabase.co"',
];
if (!requiredLines.every(line => existing.split("\n").includes(line))) {
  throw new Error("The generated hosting settings do not match the unpublished beta template.");
}

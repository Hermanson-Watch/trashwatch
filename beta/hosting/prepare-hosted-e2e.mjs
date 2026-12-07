import { execFileSync } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRef = "pzwdavhjpwhqbzavutyc";
const [output, origin, ...extra] = process.argv.slice(2);
if (!output || !origin || extra.length ||
    !/^https:\/\/trashwatch-private-beta\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(origin)) {
  throw new Error("Usage: node beta/hosting/prepare-hosted-e2e.mjs NEW_OUTPUT_DIRECTORY https://trashwatch-private-beta.ACCOUNT-SUBDOMAIN.workers.dev");
}
const target = resolve(output);
const prepare = fileURLToPath(new URL("./prepare.mjs", import.meta.url));
execFileSync(process.execPath, [prepare, target], { stdio: "inherit" });

const config = join(target, "wrangler.toml");
const existing = await readFile(config, "utf8");
if (!/^workers_dev = false$/m.test(existing) || !/^preview_urls = false$/m.test(existing) ||
    !/^name = "trashwatch-private-beta"$/m.test(existing) || !/^run_worker_first = true$/m.test(existing)) {
  throw new Error("The generated hosting settings do not match the unpublished beta template.");
}
await appendFile(config, `
# P3.8 target metadata. Publication stays disabled in this package.
[vars]
BETA_APP_ORIGIN = "${origin}"
BETA_PROJECT_REF = "${projectRef}"
SUPABASE_URL = "https://${projectRef}.supabase.co"
`);

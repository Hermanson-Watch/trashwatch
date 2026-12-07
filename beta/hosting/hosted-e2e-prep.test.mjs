import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("P3.8 stages only the exact HTTPS workers.dev origin and beta ref", async () => {
  const temp = await mkdtemp(join(tmpdir(), "trashwatch-hosted-e2e-"));
  const out = join(temp, "bundle");
  const script = fileURLToPath(new URL("./prepare-hosted-e2e.mjs", import.meta.url));
  const run = origin => spawnSync(process.execPath, [script, out, origin], { encoding:"utf8" });
  try {
    for (const invalid of ["http://trashwatch-private-beta.synthetic.workers.dev",
      "https://trashwatch-private-beta.synthetic.workers.dev/", "https://another.synthetic.workers.dev",
      "https://trashwatch-private-beta.synthetic.workers.dev:443",
      "https://trashwatch-private-beta.synthetic.workers.dev.evil.invalid"]) {
      assert.notEqual(run(invalid).status, 0, invalid);
    }
    const result = run("https://trashwatch-private-beta.synthetic.workers.dev");
    assert.equal(result.status, 0, result.stderr);
    const config = await readFile(join(out, "wrangler.toml"), "utf8");
    assert.match(config, /^BETA_APP_ORIGIN = "https:\/\/trashwatch-private-beta\.synthetic\.workers\.dev"$/m);
    assert.match(config, /^BETA_PROJECT_REF = "pzwdavhjpwhqbzavutyc"$/m);
    assert.match(config, /^SUPABASE_URL = "https:\/\/pzwdavhjpwhqbzavutyc\.supabase\.co"$/m);
    assert.match(config, /^workers_dev = false$/m);
    assert.match(config, /^preview_urls = false$/m);
    assert.doesNotMatch(config, /SUPABASE_SERVICE_ROLE_KEY|BETA_PASSWORD_KEY|LOGIN_RATE_PEPPER|GEOAPIFY_API_KEY|account_id/);
  } finally {
    await rm(temp, {recursive:true, force:true});
  }
});

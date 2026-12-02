const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { promisify } = require("node:util");

const exec = promisify(execFile);
const container = process.env.TRASHWATCH_TEST_CONTAINER;
assert.ok(container, "Set TRASHWATCH_TEST_CONTAINER to a disposable PostgreSQL container");

const sql = async (statement) => (await exec("docker", [
  "exec", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
  "-U", "postgres", "-d", "trashwatch_limiter_test", "-c", statement,
])).stdout.trim();
const user = (id) => "00000000-0000-4000-8000-" + String(id).padStart(12, "0");
const consume = (id, settings = "", holdLock = false) => sql(
  "SET statement_timeout = '15s'; SET ROLE service_role; " + settings +
  " SELECT public.consume_geocode_limit('" + user(id) + "');" + (holdLock ? " SELECT pg_sleep(0.1);" : "")
);

async function burst(ids) {
  const results = await Promise.all(ids.map((id) => consume(id, "", true)));
  assert.ok(results.every((result) => result === "t" || result === "f"));
  return results.filter((result) => result === "t").length;
}

test("Original und Korrektur unter parallelen Zugriffen und an UTC-Grenzen", async () => {
  await exec("docker", ["exec", container, "createdb", "-U", "postgres", "trashwatch_limiter_test"]);
  let roleCreated = false;
  try {
    await sql(`
      CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.geocode_limits (bucket text PRIMARY KEY, hits integer NOT NULL DEFAULT 0);
      ALTER TABLE public.geocode_limits ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE ON public.geocode_limits TO service_role;
    `);
    roleCreated = true;
    for (const [file, fixed] of [["limiter.snapshot.sql", false], ["limiter.update.sql", true]]) {
      const definition = readFileSync(join(__dirname, file), "utf8");
      await sql(definition + `
        REVOKE EXECUTE ON FUNCTION public.consume_geocode_limit(uuid) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.consume_geocode_limit(uuid) TO service_role;
        TRUNCATE public.geocode_limits;
      `);
      assert.equal(await burst(Array(24).fill(1)), 10, file);
      assert.equal(await sql("SELECT string_agg(hits::text, ',' ORDER BY bucket) FROM public.geocode_limits"), "10,10");

      await sql("UPDATE public.geocode_limits SET hits = 499 WHERE bucket LIKE 'global:%'");
      assert.equal(await burst(Array.from({ length: 24 }, (_, i) => i + 2)), 1, file);
      assert.equal(await sql("SELECT hits FROM public.geocode_limits WHERE bucket LIKE 'global:%'"), "500");
      assert.equal(await sql("SELECT sum(hits) FROM public.geocode_limits WHERE bucket LIKE 'user:%'"), fixed ? "11" : "34");
      assert.equal(await consume(1), "f");
      assert.equal(await consume(99), "f");
      assert.equal(await sql("SELECT count(*) FROM public.geocode_limits WHERE bucket LIKE 'user:%'"), fixed ? "2" : "26");

      // Inject only the transaction time in this disposable copy.
      assert.equal(definition.match(/now\(\)/g)?.length, 2);
      await sql(definition.replaceAll("now()", "current_setting('trashwatch.test_time')::timestamptz"));
      await sql(`
        TRUNCATE public.geocode_limits;
        INSERT INTO public.geocode_limits VALUES
        ('user:${user(1)}:2026-12-01-${fixed ? '22' : '10'}', 10),
        ('global:2026-12-01', 499);
      `);
      const at = (time) => consume(1, "SET TIME ZONE 'America/Los_Angeles'; SET trashwatch.test_time = '" + time + "';");
      assert.equal(await at("2026-12-01 22:59:59.999999+00"), "f");
      assert.equal(await at("2026-12-01 23:00:00+00"), "t");
      assert.equal(await at("2026-12-01 23:59:59.999999+00"), "f");
      assert.equal(await at("2026-12-02 00:00:00+00"), "t");
      assert.equal(await sql("SELECT string_agg(bucket || '=' || hits, ',' ORDER BY bucket) FROM public.geocode_limits"),
        "global:2026-12-01=500,global:2026-12-02=1,user:" + user(1) + ":2026-12-01-" +
        (fixed ? "22=10" : "10=10") + ",user:" + user(1) + ":2026-12-01-" +
        (fixed ? "23=1" : "11=2") + ",user:" + user(1) + ":2026-12-02-" + (fixed ? "00=1" : "12=1"));

      await sql("TRUNCATE public.geocode_limits;");
      for (let i = 0; i < 10; i++) assert.equal(await at("2026-12-01 11:15:00+00"), "t");
      assert.equal(await at("2026-12-01 23:15:00+00"), fixed ? "t" : "f", file);
    }
  } finally {
    await exec("docker", ["exec", container, "dropdb", "-U", "postgres", "trashwatch_limiter_test"]);
    if (roleCreated) {
      await exec("docker", ["exec", container, "psql", "-U", "postgres", "-c", "DROP ROLE service_role"]);
    }
  }
});

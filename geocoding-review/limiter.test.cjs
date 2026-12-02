const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { PGlite } = require("@electric-sql/pglite");

for (const [file, blockedUserHits, hourFormat] of [["limiter.snapshot.sql", 3, "HH"], ["limiter.update.sql", 2, "HH24"]]) {
  test(file + " mit synthetischen Zählern prüfen", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE ROLE anon;
        CREATE ROLE authenticated;
        CREATE ROLE service_role BYPASSRLS;
        CREATE TABLE public.geocode_limits (bucket text PRIMARY KEY, hits integer NOT NULL DEFAULT 0);
        ALTER TABLE public.geocode_limits ENABLE ROW LEVEL SECURITY;
        GRANT SELECT, INSERT, UPDATE ON public.geocode_limits TO service_role;
      `);
      await db.exec(readFileSync(join(__dirname, file), "utf8"));
      await db.exec(`
        REVOKE EXECUTE ON FUNCTION public.consume_geocode_limit(uuid) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.consume_geocode_limit(uuid) TO service_role;
      `);
      for (const role of ["anon", "authenticated"]) {
        await db.exec("SET ROLE " + role);
        await assert.rejects(db.query("SELECT public.consume_geocode_limit(NULL)"), { code: "42501" });
        await db.exec("RESET ROLE");
      }
      await db.exec("SET ROLE service_role; BEGIN; SET LOCAL TIME ZONE 'America/Los_Angeles';");
      const { rows: [keys] } = await db.query(`
        SELECT 'global:' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
               to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD-${hourFormat}') AS hour
      `);
      const first = "00000000-0000-4000-8000-000000000001";
      const second = "00000000-0000-4000-8000-000000000002";
      const userKey = (user) => "user:" + user + ":" + keys.hour;
      const consume = async (user) => (await db.query(
        "SELECT public.consume_geocode_limit($1::uuid) AS allowed", [user]
      )).rows[0].allowed;
      const hits = async (bucket) => (await db.query(
        "SELECT hits FROM public.geocode_limits WHERE bucket = $1", [bucket]
      )).rows[0]?.hits;

      assert.equal(await consume(null), false);
      assert.deepEqual((await db.query("SELECT * FROM public.geocode_limits")).rows, []);
      for (let i = 1; i <= 10; i++) assert.equal(await consume(first), true);
      assert.equal(await consume(first), false);
      assert.equal(await hits(userKey(first)), 10);
      assert.equal(await hits(keys.day), 10);

      assert.equal(await consume(second), true);
      assert.equal(await hits(userKey(second)), 1);
      assert.equal(await hits(keys.day), 11);

      await db.query("UPDATE public.geocode_limits SET hits = 499 WHERE bucket = $1", [keys.day]);
      assert.equal(await consume(second), true);
      assert.equal(await hits(keys.day), 500);
      assert.equal(await consume(second), false);
      assert.equal(await hits(keys.day), 500);
      assert.equal(await hits(userKey(second)), blockedUserHits);
      await db.exec("ROLLBACK");
      assert.deepEqual((await db.query("SELECT * FROM public.geocode_limits")).rows, []);
    } finally {
      await db.close();
    }
  });
}

import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(new URL("../p0-local/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");

test("PostgreSQL: RLS, Eigentum, Löschsperre und Meldungslimit", async () => {
  const db = new PGlite();
  try {
    // Minimal Supabase SQL interfaces. No auth server, REST, functions or object storage.
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create schema storage;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
      $$;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text, primary key(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to authenticated,service_role;
      grant select on storage.objects to authenticated;
      grant all on storage.objects to service_role;
    `);
    const migrations = new URL("../p0-local/supabase/migrations/", import.meta.url);
    for (const file of (await readdir(migrations)).filter(file => file.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, migrations), "utf8"));
    }
    const a = "00000000-0000-0000-0000-000000000001";
    const b = "00000000-0000-0000-0000-000000000002";
    await db.query("insert into auth.users values ($1),($2)", [a, b]);
    const session = async uid => {
      await db.exec("set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
    };
    const insert = uid => db.query(
      "insert into reports (user_id,address,category,amount) values ($1,'Test','Wilder Müll','Kleine Menge') returning id",
      [uid],
    );
    await session(a);
    const { id } = (await insert(a)).rows[0];
    await assert.rejects(insert(b), { code: "42501" });
    await assert.rejects(db.query("select p0_consume('upload',$1)", [b]), { code: "42501" });
    await session(b);
    await insert(b);
    assert.equal((await db.query("select id from reports where user_id=$1", [a])).rows.length, 0);
    await assert.rejects(db.query("update reports set address='Anders'"), { code: "42501" });
    await db.exec("reset role");
    const path = a + "/" + id + "/photo.jpg";
    await assert.rejects(db.query("insert into storage.objects values ('report-images',$1)", [b + "/" + id + "/photo.jpg"]), { code: "42501" });
    await db.query("insert into storage.objects values ('report-images',$1)", [path]);
    await db.query("select p0_attach_photo($1,$2)", [a, id]);
    await session(a);
    assert.deepEqual((await db.query("select name from storage.objects")).rows, [{ name: path }]);
    await session(b);
    assert.deepEqual((await db.query("select name from storage.objects")).rows, []);
    await db.exec("reset role");
    await db.query("update reports set deleting_at=now() where id=$1", [id]);
    await assert.rejects(db.query("select p0_finish_delete($1,$2)", [a, id]), { code: "PT409" });
    await assert.rejects(db.query("insert into storage.objects values ('report-images',$1)", [path]), { code: "42501" });
    await db.query("delete from storage.objects where name=$1", [path]);
    await db.query("select p0_finish_delete($1,$2)", [a, id]);
    assert.deepEqual((await db.query("select * from report_images")).rows, []);
    await session(a);
    for (let i = 0; i < 4; i++) await insert(a);
    await assert.rejects(insert(a), { code: "PT429" });
    await db.exec("reset role");
    await db.query("select p0_private.consume('global-fixture',$1,1,1)", [a]);
    await assert.rejects(db.query("select p0_private.consume('global-fixture',$1,1,1)", [b]), { code: "PT429" });
    const { rows } = await db.query("select scope,count from p0_private.usage where operation='global-fixture' order by scope");
    assert.deepEqual(rows, [{scope:a,count:1}, {scope:"all",count:1}]);
  } finally {
    await db.close();
  }
});

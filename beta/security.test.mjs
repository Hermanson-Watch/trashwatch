import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { betaConfig } from "./browser-config.mjs";

const require = createRequire(new URL("../p0-local/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");

test("Beta-Browser akzeptiert ausschließlich getrenntes HTTPS-Projekt oder lokale API und öffentlichen Schlüssel", () => {
  const page = "https://beta.example.invalid/";
  const projectRef = "testprojectabcdefghi";
  const config = { projectRef, url: "https://" + projectRef + ".supabase.co", publicKey: "sb_publishable_synthetic" };
  assert.deepEqual(betaConfig(config, page), {url:config.url, publicKey:config.publicKey});
  assert.equal(betaConfig({ ...config, url:"http://127.0.0.1:54321" }, "http://127.0.0.1:8000").url, "http://127.0.0.1:54321");
  for (const change of [
    { url: "https://other.invalid" },
    { url: config.url + "/other" },
    { url: "http://127.0.0.1:54321" },
    { projectRef: "bqhaddawiuvgrlvgkgqj", url: "https://bqhaddawiuvgrlvgkgqj.supabase.co" },
    { publicKey: "sb_secret_synthetic" },
  ]) assert.throws(() => betaConfig({ ...config, ...change }, page));
});

test("Generierte Beta: private Testnutzer, Eigentum, Limits, Löschung und keine direkten Fotos", async () => {
  const temp = await mkdtemp(join(tmpdir(), "trashwatch-beta-"));
  const out = join(temp, "generated");
  const db = new PGlite();
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL("./build.mjs", import.meta.url)), out]);
    const html = await readFile(join(out, "web/index.html"), "utf8");
    const app = await readFile(join(out, "web/app.mjs"), "utf8");
    assert.match(html, /id="betaShell" hidden/);
    assert.match(html, /form-action 'none'/);
    assert.match(app, /signInWithPassword/);
    assert.doesNotMatch(app, /signInAnonymously|createSignedUrl/);
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create schema storage;
      create table auth.users(id uuid primary key, is_anonymous boolean not null default false);
      create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id), not_after timestamptz);
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql as \$\$
        select jsonb_build_object(
          'session_id',nullif(current_setting('request.jwt.claim.session_id', true),''),
          'iat',nullif(current_setting('request.jwt.claim.iat', true),'')::bigint)
      \$\$;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text, primary key(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to authenticated,service_role;
      grant select,insert,update on storage.objects to authenticated;
      grant all on storage.objects to service_role;
    `);
    const path = join(out, "supabase/migrations");
    for (const file of (await readdir(path)).filter(file => file.endsWith(".sql")).sort()) {
      await db.exec(await readFile(join(path, file), "utf8"));
    }
    const a = "00000000-0000-4000-8000-000000000001";
    const b = "00000000-0000-4000-8000-000000000002";
    const c = "00000000-0000-4000-8000-000000000003";
    const anonymous = "00000000-0000-4000-8000-000000000004";
    await db.query("insert into auth.users values ($1,false),($2,false),($3,false),($4,true)", [a,b,c,anonymous]);
    await db.query("insert into p0_private.beta_testers values ($1),($2),($3)", [a,b,anonymous]);
    await db.query("insert into auth.sessions values ($1,$1),($2,$2),($3,$3),($4,$4)",[a,b,c,anonymous]);
    async function role(name, uid = "") {
      await db.exec("reset role; set role " + name);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
      await db.query("select set_config('request.jwt.claim.session_id',$1,false)", [uid]);
      await db.query("select set_config('request.jwt.claim.iat',$1,false)", [String(Math.floor(Date.now()/1000))]);
    }
    const access = async () => (await db.query("select beta_can_access() as ok")).rows[0].ok;
    const insert = uid => db.query(
      "insert into reports (user_id,address,category,amount) values ($1,'Test','Wilder Müll','Kleine Menge') returning id,report_number,status", [uid]);
    await role("anon");
    await assert.rejects(access(), {code:"42501"});
    await role("authenticated", c);
    assert.equal(await access(), false);
    await assert.rejects(insert(c), {code:"42501"});
    await role("authenticated", anonymous);
    assert.equal(await access(), false);
    await assert.rejects(insert(anonymous), {code:"42501"});
    await role("authenticated", a);
    assert.equal(await access(), true);
    await assert.rejects(insert(b), {code:"42501"});
    await assert.rejects(db.query("select beta_service_check($1,$2,$3)", [b,b,Math.floor(Date.now()/1000)]), {code:"42501"});
    await assert.rejects(db.query("select p0_private.beta_allowed($1)", [b]), {code:"42501"});
    await assert.rejects(db.query("select beta_consume_geocode($1)", [a]), {code:"42501"});
    const report = (await insert(a)).rows[0];
    assert.match(report.report_number, /^TW-/);
    assert.equal(report.status, "submitted");
    const object = a + "/" + report.id + "/photo.jpg";
    await assert.rejects(db.query("insert into storage.objects values ('report-images',$1)", [object]), {code:"42501"});
    await role("service_role");
    await db.query("insert into storage.objects values ('report-images',$1)", [object]);
    await db.query("select p0_attach_photo($1,$2)", [a,report.id]);
    const consume = async id => (await db.query("select beta_consume_geocode($1) as ok", [id])).rows[0].ok;
    assert.equal(await consume(c), false);
    for (let i=0; i<10; i++) assert.equal(await consume(a), true);
    assert.equal(await consume(a), false);
    await role("authenticated", b);
    assert.deepEqual((await db.query("select id from reports")).rows, []);
    assert.deepEqual((await db.query("select report_id from report_images")).rows, []);
    await role("authenticated", a);
    assert.equal((await db.query("select report_id from report_images")).rows.length, 1);
    assert.deepEqual((await db.query("select name from storage.objects")).rows, []);
    await db.exec("reset role");
    await db.query("delete from p0_private.beta_testers where user_id=$1", [a]);
    await role("authenticated", a);
    assert.equal(await access(), false);
    assert.deepEqual((await db.query("select id from reports")).rows, []);
    await role("service_role");
    await db.query("select p0_begin_delete($1,$2)", [b,report.id]);
    await db.query("select p0_finish_delete($1,$2)", [b,report.id]);
    assert.equal((await db.query("select id from reports")).rows.length, 1);
    await db.query("select p0_begin_delete($1,$2)", [a,report.id]);
    await assert.rejects(db.query("select p0_finish_delete($1,$2)", [a,report.id]), {code:"PT409"});
    await db.query("delete from storage.objects where name=$1", [object]);
    await db.query("select p0_finish_delete($1,$2)", [a,report.id]);
    assert.deepEqual((await db.query("select id from reports")).rows, []);
    assert.deepEqual((await db.query("select report_id from report_images")).rows, []);
    // Session invalidation must affect RLS without waiting for token expiry.
    await db.exec("reset role");
    await db.query("insert into p0_private.beta_testers values ($1)", [a]);
    await role("authenticated", a);
    assert.equal(await access(), true);
    assert.equal((await db.query("select beta_revoke_current_session() as ok")).rows[0].ok,true);
    assert.equal(await access(), false);
    await assert.rejects(insert(a), {code:"42501"});
    await role("service_role");
    const burst = async (id,max) => (await db.query("select beta_consume_login($1,$2) as ok",[id,max])).rows[0].ok;
    const digest="a".repeat(64);
    for(let i=0;i<5;i++)assert.equal(await burst(digest,5),true);
    assert.equal(await burst(digest,5),false);
    assert.equal(await burst("invalid",5),false);
  } finally {
    await db.close();
    await rm(temp, {recursive:true, force:true});
  }
});

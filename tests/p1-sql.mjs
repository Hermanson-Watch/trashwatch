import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(new URL("../p0-local/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");
const fixture = new URL("../p1-local/supabase/migrations/20261130010000_fixture.sql", import.meta.url);
const legacyCheck = new URL("../p1-compat/005_read_only_legacy_image.sql", import.meta.url);
const formatCheck = new URL("../p1-compat/006_read_only_legacy_url_format.sql", import.meta.url);
const rawKeyCheck = new URL("../p1-compat/007_read_only_legacy_storage_match.sql", import.meta.url);
const migration = new URL("../p1-compat/010_access_and_media.sql", import.meta.url);

test("P1: historische Daten, private Mehrfachfotos, Altpfade, Limits und Löschung", async () => {
  const db = new PGlite();
  try {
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
      create table storage.buckets(id text primary key, name text, public boolean,
        file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text, primary key(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to authenticated,service_role;
      grant all on storage.objects to service_role;
    `);
    await db.exec(await readFile(fixture, "utf8"));
    const a = "00000000-0000-0000-0000-000000000001";
    const b = "00000000-0000-0000-0000-000000000002";
    const legacyA = a + "/1/legacy.jpg", second = a + "/1/second.webp";
    const orphan = a + "/1/orphan.png", legacyB = b + "/2/private.jpg";
    await db.query("insert into auth.users values ($1),($2)", [a, b]);
    await db.query("insert into reports (user_id,enviroment) values ($1,'Wald'),($2,null),($1,null),(null,null)", [a,b]);
    await db.exec("update reports set report_number='TW-ALT-000001' where id=1");
    await db.query("insert into report_images (report_id,image_url,ai_analyzed) values (1,$1,true),(1,$2,null),(2,$3,null),(3,$3,null)", [legacyA,second,legacyB]);
    await db.query("insert into storage.objects values ('report-images',$1),('report-images',$2),('report-images',$3),('report-images',$4)", [legacyA,second,orphan,legacyB]);
    const legacyKey = "Archive/slot_1/Photo@1.JPG";
    await db.query("insert into storage.objects values ('report-images',$1)", [legacyKey]);
    await db.exec("create policy fixture_other_bucket on storage.objects for all to authenticated using (bucket_id='other') with check (bucket_id='other')");
    const candidate = await readFile(migration, "utf8");
    await db.exec("create table public.extra_fk (id bigint references public.reports(id))");
    await assert.rejects(db.exec(candidate), /Produktionsvertrag prüfen/);
    await db.exec("rollback; drop table public.extra_fk");
    await db.exec("grant execute on function consume_geocode_limit(uuid) to authenticated");
    await assert.rejects(db.exec(candidate), /Funktionsbesitz und Ausführungsrechte prüfen/);
    await db.exec("rollback; revoke execute on function consume_geocode_limit(uuid) from authenticated");
    const acl = async () => (await db.query(`select proacl::text from pg_proc where oid in
      ('public.consume_geocode_limit(uuid)'::regprocedure, 'public.assign_report_number()'::regprocedure)
      order by proname`)).rows;
    const initialAcl = await acl();
    await db.exec(candidate);
    assert.deepEqual(await acl(), initialAcl);
    const session = async uid => {
      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
    };
    const rows = async (sql, params) => (await db.query(sql, params)).rows;
    await session(a);
    assert.deepEqual(await rows("select report_number,enviroment from reports where id=1"), [{report_number:"TW-ALT-000001",enviroment:"Wald"}]);
    assert.deepEqual(await rows("select name from storage.objects order by name"), [{name:legacyA},{name:second}]);
    await assert.rejects(db.query("insert into storage.objects values ('report-images',$1)", [a + "/1/direct.jpg"]), {code:"42501"});
    await assert.rejects(db.query("insert into report_images (report_id,image_url) values (1,$1)", [orphan]), {code:"42501"});
    await db.exec("insert into storage.objects values ('other','local-only')");
    await assert.rejects(db.query("select consume_geocode_limit($1)", [b]), {code:"42501"});
    await assert.rejects(db.query("select p0_photo_paths($1,1)", [a]), {code:"42501"});
    await assert.rejects(db.query("insert into reports (user_id,address,category,amount,latitude) values ($1,'Test','Müll','Klein',49)", [a]), {code:"23514"});
    const [fresh] = await rows(`insert into reports (user_id,address,category,amount,municipality,place_type)
      values ($1,'Test','Müll','Klein','Nürnberg','park') returning report_number,status,suggested_authority`, [a]);
    assert.match(fresh.report_number, /^TW-\d{4}-\d{6,}$/);
    assert.equal(fresh.status, "submitted");
    assert.match(fresh.suggested_authority, /^SÖR/);
    await session(b);
    assert.deepEqual(await rows("select name from storage.objects where bucket_id='report-images'"), [{name:legacyB}]);
    await db.exec("reset role; set role service_role");
    assert.deepEqual(await rows("select consume_geocode_limit($1)", [a]), [{consume_geocode_limit:true}]);
    await db.query("select p0_begin_delete($1,1)", [b]);
    assert.deepEqual(await rows("select deleting_at from reports where id=1"), [{deleting_at:null}]);
    await assert.rejects(db.query("select p0_begin_delete($1,3)", [a]), {code:"PT409"});
    assert.deepEqual(await rows("select deleting_at from reports where id=3"), [{deleting_at:null}]);
    // An unlinked legacy object requires review before the report enters the queue.
    await assert.rejects(db.query("select p0_begin_delete($1,1)", [a]), {code:"PT409"});
    const trusted = "https://synthetic.supabase.co";
    const url = trusted + "/storage/v1/object/sign/report-images/" + orphan + "?token=synthetic";
    const [{id: historicalId}] = await rows(
      "insert into report_images (report_id,image_url) values (1,$1) returning id", [url]);
    const diagnostic = (await readFile(legacyCheck, "utf8"))
      .replace("REPLACE-WITH-VERIFIED-PROJECT", "synthetic")
      .replace("values (1::bigint", "values (" + historicalId + "::bigint");
    const formatQuery = (await readFile(formatCheck, "utf8"))
      .replace("REPLACE-WITH-VERIFIED-PROJECT", "synthetic")
      .replace("values (1::bigint", "values (" + historicalId + "::bigint");
    assert.deepEqual(await rows(formatQuery), [{
      image_exists:true, verified_origin_configured:true, url_form:"https",
      host_class:"configured_project_host", route_class:"storage_object", route_mode:"sign",
      bucket_class:"expected_bucket", has_query:true, has_fragment:false,
      path_has_percent_encoding:false, path_has_whitespace:false, expected_key_shape:true,
      noncanonical_origin_case:false, has_outer_whitespace:false,
    }]);
    const transform = url.replace("/object/", "/render/image/").replace("orphan.png", "orphan%20photo.png");
    await db.query("update report_images set image_url=$1 where id=$2", [transform, historicalId]);
    const [transformFormat] = await rows(formatQuery);
    assert.equal(transformFormat.route_class, "storage_image_transform");
    assert.equal(transformFormat.path_has_percent_encoding, true);
    assert.equal(transformFormat.expected_key_shape, false);
    assert.ok(!JSON.stringify(transformFormat).includes("synthetic"));
    await db.query("update report_images set image_url=$1 where id=$2", [url,historicalId]);
    const [match] = await rows(diagnostic);
    assert.equal(match.assessment, "exact_metadata_match");
    assert.equal(match.exact_object_count, 1);
    assert.equal(JSON.stringify(match).includes("token"), false);
    const rawKeyQuery = (await readFile(rawKeyCheck, "utf8"))
      .replace("REPLACE-WITH-VERIFIED-PROJECT", "synthetic")
      .replace("values (1::bigint", "values (" + historicalId + "::bigint");
    const rawKeyUrl = url.replace(orphan, legacyKey);
    await db.query("update report_images set image_url=$1 where id=$2", [rawKeyUrl,historicalId]);
    assert.deepEqual(await rows(rawKeyQuery), [{
      image_exists:true, report_exists:true, key_usable:true, exact_object_count:1,
      other_matching_references:0, owner_folder_matches:false, report_folder_matches:false,
      assessment:"unique_storage_key_match",
    }]);
    await db.query("update report_images set image_url=$1 where id=$2", [rawKeyUrl.replace("Photo@", "photo@"),historicalId]);
    assert.equal((await rows(rawKeyQuery))[0].exact_object_count, 0);
    await db.query("update report_images set image_url=$1 where id=$2", [rawKeyUrl.replace("slot_1", ".."),historicalId]);
    assert.equal((await rows(rawKeyQuery))[0].key_usable, false);
    await db.query("update report_images set image_url=$1 where id=$2", [url.replace(trusted, trusted + ".invalid"),historicalId]);
    assert.equal((await rows(diagnostic))[0].assessment, "manual_review_required");
    await db.query("update report_images set image_url=$1 where id=$2", [url.replace(orphan, legacyB), historicalId]);
    const [foreignMatch] = await rows(diagnostic);
    assert.equal(foreignMatch.exact_object_count, 1);
    assert.equal(foreignMatch.owner_path_matches, false);
    assert.equal(foreignMatch.assessment, "manual_review_required");
    await db.query("update report_images set image_url=$1 where id=$2", [url,historicalId]);
    const [{id: sharedId}] = await rows(
      "insert into report_images (report_id,image_url) values (2,$1) returning id", [orphan]);
    assert.equal((await rows(diagnostic))[0].assessment, "manual_review_required");
    await db.query("delete from report_images where id=$1", [sharedId]);
    await assert.rejects(db.query("select p0_begin_delete($1,6)", [a]), {code:"PT409"});
    assert.deepEqual(await rows("select deleting_at from reports where id in (1,6) order by id"),
      [{deleting_at:null},{deleting_at:null}]);
    // Model an independently approved correction in the disposable fixture only.
    await db.query("update report_images set image_url=$1 where id=$2", [orphan,historicalId]);
    await assert.rejects(db.query("insert into storage.objects values ('report-images',$1)", [a + "/1/stale.jpg"]), {code:"42501"});
    const p1photo = a + "/1/photo.jpg";
    await db.query("insert into storage.objects values ('report-images-clean-p1',$1)", [p1photo]);
    await db.query("select p0_attach_photo($1,1)", [a]);
    await session(a);
    assert.deepEqual(await rows("select name from storage.objects where bucket_id='report-images-clean-p1'"), [{name:p1photo}]);
    await session(b);
    assert.deepEqual(await rows("select name from storage.objects where bucket_id='report-images-clean-p1'"), []);
    await db.exec("reset role; set role service_role");
    await assert.rejects(db.query("update storage.objects set bucket_id='report-images' where name=$1", [p1photo]), {code:"42501"});
    await db.query("select p0_begin_delete($1,1)", [a]);
    assert.deepEqual(await rows("select * from p0_photo_paths($1,1)", [a]),
      [{bucket_id:"report-images",object_name:legacyA},{bucket_id:"report-images",object_name:orphan},
       {bucket_id:"report-images-clean-p1",object_name:p1photo},{bucket_id:"report-images",object_name:second}]);
    await assert.rejects(db.query("select p0_finish_delete($1,1)", [a]), {code:"PT409"});
    await assert.rejects(db.query("insert into storage.objects values ('report-images',$1)", [a + "/1/photo.jpg"]), {code:"42501"});
    // Simulate the Storage API removing the objects listed by the deletion RPC.
    await db.query("delete from storage.objects where name=any($1)", [[legacyA,second,orphan,p1photo]]);
    await db.query("select p0_finish_delete($1,1)", [a]);
    assert.deepEqual(await rows("select id from reports order by id"), [{id:2},{id:3},{id:4},{id:6}]);
    assert.deepEqual(await rows("select report_id from report_images order by report_id"), [{report_id:2},{report_id:3}]);
  } finally {
    await db.close();
  }
});

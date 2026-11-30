import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { validateP0Config } from "../p0-client.mjs";

const require = createRequire(new URL("../p0-local/package.json", import.meta.url));
const { createClient } = require("@supabase/supabase-js");
const jpegCodec = require("jpeg-js");

test("P1: vor dem Wechsel ausgestellte Uploadlinks im lokalen Storage", {
  skip: process.env.TRASHWATCH_TEST_CUTOVER !== "1" && "Nur auf einem vorbereiteten, leeren lokalen P1-Testprofil.",
  timeout: 60000,
}, async t => {
  const cwd = new URL("../p1-local/", import.meta.url);
  const status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], { cwd, stdio:["ignore","pipe","ignore"] }));
  const { url, publicKey } = validateP0Config({ url: status.API_URL, publicKey: status.PUBLISHABLE_KEY || status.ANON_KEY });
  const options = { auth: { persistSession:false, autoRefreshToken:false },
    global: { fetch: (input, init) => {
      assert.equal(new URL(input instanceof Request ? input.url : input).origin, url);
      return fetch(input, { ...init, redirect:"error" });
    } } };
  const guest = createClient(url, publicKey, options);
  const noSession = createClient(url, publicKey, options);
  const legacyBucket = "report-images";
  const cleanBucket = "report-images-clean-p1";
  const bearer = noSession.storage.from(legacyBucket);
  const cleanBearer = noSession.storage.from(cleanBucket);
  assert.ok(status.SERVICE_ROLE_KEY, "Lokaler Dienstschlüssel fehlt.");
  const admin = createClient(url, status.SERVICE_ROLE_KEY, {
    ...options, global:{ ...options.global, headers:{ apikey:publicKey } },
  });
  const before = await admin.from("reports").select("deleting_at").limit(0);
  assert.equal(before.error?.code, "42703", "Das Profil muss vor der Kandidatenmigration stehen.");
  const signup = await guest.auth.signInAnonymously();
  assert.ok(signup.data.user && !signup.error, "Lokale Gastanmeldung fehlgeschlagen.");
  const input = Buffer.from(readFileSync(new URL("./photo.base64", import.meta.url), "utf8").trim(), "base64");
  const {width, height, data} = jpegCodec.decode(input);
  const clean = jpegCodec.encode({width, height, data}, 80).data;
  const exif = Buffer.from("Exif\0\0");
  assert.ok(input.includes(exif));
  assert.ok(!Buffer.from(clean).includes(exif));
  const uploadOptions = { contentType:"image/jpeg" };
  const cases = [];
  for (const name of ["legacy.jpg", "photo.jpg"]) {
    for (const upsert of [false, true]) {
      const report = await guest.from("reports").insert({
        address:"Synthetische Uploadabnahme", category:"Wilder Müll", amount:"Kleine Menge",
        user_id:signup.data.user.id,
      }).select("id").single();
      assert.ok(report.data?.id, "Synthetische Meldung fehlt.");
      const path = signup.data.user.id + "/" + report.data.id + "/" + name;
      const { data } = await guest.storage.from(legacyBucket).createSignedUploadUrl(path, { upsert });
      assert.ok(data?.token, "Eine Testberechtigung konnte vor dem Wechsel nicht ausgestellt werden.");
      cases.push({ name, upsert, path, reportId:report.data.id, token:data.token });
    }
  }
  const controlPath = cases[0].path.replace(/legacy[.]jpg$/, "control.jpg");
  const control = await guest.storage.from(legacyBucket).createSignedUploadUrl(controlPath);
  assert.ok(control.data?.token, "Die Kontroll-Berechtigung fehlt.");
  const beforeControl = await bearer.uploadToSignedUrl(controlPath, control.data.token, clean, uploadOptions);
  assert.ok(!beforeControl.error, "Die Kontroll-Anfrage vor der Migration muss funktionieren.");
  assert.ok(!(await admin.storage.from(legacyBucket).remove([controlPath])).error);
  for (const entry of cases.filter(entry => entry.upsert)) {
    const stored = await admin.storage.from(legacyBucket).upload(entry.path, clean, uploadOptions);
    assert.ok(!stored.error, "Das synthetische Altbild konnte nicht angelegt werden.");
    const attached = await admin.from("report_images").insert({
      report_id:entry.reportId, image_url:entry.path, image_type:"before",
    });
    assert.ok(!attached.error, "Das synthetische Altbild konnte nicht zugeordnet werden.");
  }
  for (const issuer of [guest, admin]) {
    const earlyLink = await issuer.storage.from(cleanBucket).createSignedUploadUrl(cases[2].path);
    assert.ok(earlyLink.error, "Der neue Bucket darf vor der Migration keine Uploadlinks ausstellen.");
  }

  copyFileSync(new URL("../p1-compat/010_access_and_media.sql", import.meta.url),
    new URL("supabase/migrations/20261130010001_compat.sql", cwd));
  execFileSync("supabase", ["migration", "up", "--local"], { cwd, stdio:["ignore","ignore","inherit"] });

  for (let attempt = 0; attempt < 20; attempt++) {
    const ready = await admin.from("reports").select("deleting_at").limit(0);
    if (!ready.error) break;
    assert.ok(attempt < 19, "Das lokale Schema war nach der Migration nicht verfügbar.");
    await delay(250);
  }
  async function uploadViaMedia(entry) {
    const response = await options.global.fetch(url + "/functions/v1/report-media?action=upload&id=" + entry.reportId, {
      method:"POST", headers:{ apikey:publicKey, Authorization:"Bearer " + signup.data.session.access_token,
        "Content-Type":"image/jpeg" }, body:input,
    });
    assert.equal(response.status, 200, "Die bereinigte Pipeline muss EXIF-haltige Eingaben verarbeiten.");
    const stored = await admin.storage.from(cleanBucket).download(entry.path);
    assert.ok(stored.data, "Bereinigtes Bild im neuen Bucket fehlt.");
    const bytes = Buffer.from(await stored.data.arrayBuffer());
    assert.ok(!bytes.includes(exif), "Die Pipeline muss EXIF entfernen.");
    return bytes;
  }
  const reservedExisting = cases.find(entry => entry.name === "photo.jpg" && entry.upsert);
  const cleanBefore = await uploadViaMedia(reservedExisting);
  const legacyRead = await guest.storage.from(legacyBucket).createSignedUrl(reservedExisting.path, 60);
  const cleanRead = await guest.storage.from(cleanBucket).createSignedUrl(reservedExisting.path, 60);
  assert.ok(legacyRead.data && cleanRead.data, "Beide zugeordneten Bilder müssen privat lesbar bleiben.");

  for (const bucketId of [legacyBucket, cleanBucket]) {
    const afterMint = await guest.storage.from(bucketId).createSignedUploadUrl(cases[2].path);
    assert.ok(afterMint.error, "Gäste dürfen keine Uploadlinks mehr ausstellen.");
    const direct = await guest.storage.from(bucketId).upload(cases[2].path, input, uploadOptions);
    assert.ok(direct.error, "Direkter Gast-Upload muss gesperrt sein.");
  }

  for (const entry of cases) {
    for (const [bucketId, client] of [[legacyBucket, bearer], [cleanBucket, cleanBearer]]) {
      const result = await client.uploadToSignedUrl(entry.path, entry.token, input,
        { ...uploadOptions, upsert:entry.upsert });
      assert.ok(result.error, "Ein Altlink wurde nach dem Wechsel akzeptiert.");
      const object = await admin.storage.from(bucketId).download(entry.path);
      const stored = object.data ? Buffer.from(await object.data.arrayBuffer()) : null;
      if (bucketId === legacyBucket && entry.upsert) {
        assert.ok(stored?.equals(clean), "Das Altbild wurde verändert.");
      } else if (bucketId === cleanBucket && entry === reservedExisting) {
        assert.ok(stored?.equals(cleanBefore), "Das bereinigte Bild wurde verändert.");
      } else {
        assert.equal(stored, null, "Der abgewiesene Altlink hinterließ ein Objekt.");
      }
      t.diagnostic(`${bucketId} · ${entry.name} · ${entry.upsert ? "Überschreiben" : "Anlegen"} · abgewiesen`);
    }
  }
  await uploadViaMedia(cases.find(entry => entry.name === "photo.jpg" && !entry.upsert));
});

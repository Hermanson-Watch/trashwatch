import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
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
  const bearer = createClient(url, publicKey, options).storage.from("report-images");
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
      const { data } = await guest.storage.from("report-images").createSignedUploadUrl(path, { upsert });
      assert.ok(data?.token, "Eine Testberechtigung konnte vor dem Wechsel nicht ausgestellt werden.");
      cases.push({ name, upsert, path, reportId:report.data.id, token:data.token });
    }
  }
  const controlPath = cases[0].path.replace(/legacy[.]jpg$/, "control.jpg");
  const control = await guest.storage.from("report-images").createSignedUploadUrl(controlPath);
  assert.ok(control.data?.token, "Die Kontroll-Berechtigung fehlt.");
  const beforeControl = await bearer.uploadToSignedUrl(controlPath, control.data.token, clean, uploadOptions);
  assert.ok(!beforeControl.error, "Die Kontroll-Anfrage vor der Migration muss funktionieren.");
  assert.ok(!(await admin.storage.from("report-images").remove([controlPath])).error);
  const legacyExisting = cases.find(entry => entry.name === "legacy.jpg" && entry.upsert);
  assert.ok(!(await admin.storage.from("report-images").upload(legacyExisting.path, clean, uploadOptions)).error);

  copyFileSync(new URL("../p1-compat/010_access_and_media.sql", import.meta.url),
    new URL("supabase/migrations/20261130010001_compat.sql", cwd));
  execFileSync("supabase", ["migration", "up", "--local"], { cwd, stdio:["ignore","ignore","inherit"] });

  const reservedExisting = cases.find(entry => entry.name === "photo.jpg" && entry.upsert);
  assert.ok(!(await admin.storage.from("report-images").upload(reservedExisting.path, clean, uploadOptions)).error);
  // Seed the already validated comparison image through the existing table contract.
  const attached = await admin.from("report_images").insert({
    report_id:reservedExisting.reportId, image_url:reservedExisting.path, image_type:"before",
  });
  assert.ok(!attached.error, "Das lokale Vergleichsbild konnte nicht zugeordnet werden.");
  const afterMint = await guest.storage.from("report-images").createSignedUploadUrl(cases[2].path);
  assert.ok(afterMint.error, "Ein Gast darf nach dem Wechsel keine neuen Uploadlinks ausstellen.");

  for (const entry of cases) {
    const result = await bearer.uploadToSignedUrl(entry.path, entry.token, input, { ...uploadOptions, upsert:entry.upsert });
    if (entry.name === "legacy.jpg") assert.ok(result.error, "Alter Pfad muss gesperrt sein.");
    const object = await admin.storage.from("report-images").download(entry.path);
    const stored = object.data ? Buffer.from(await object.data.arrayBuffer()) : null;
    if (!result.error) assert.ok(stored?.equals(input), "Ein akzeptiertes Original muss unverändert erkennbar sein.");
    else if (entry.upsert) assert.ok(stored?.equals(clean), "Bei Abweisung muss das bestehende Bild unverändert bleiben.");
    else assert.equal(stored, null, "Bei Abweisung darf kein Objekt angelegt werden.");
    t.diagnostic(`${entry.name} · ${entry.upsert ? "Überschreiben" : "Anlegen"} · ${result.error ? "abgewiesen" : "akzeptiert; EXIF blieb erhalten"}`);
  }
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validateP0Config } from "../p0-client.mjs";

const profile = process.env.TRASHWATCH_TEST_PROFILE ?? "p0";
if (!["p0", "p1"].includes(profile)) throw new Error("Unbekanntes lokales Testprofil.");

test("Isolierter Supabase-Stack: Gäste, Dateien, Löschung und Tagesgrenzen", { timeout: 60000 }, async () => {
  const status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], {
    cwd: new URL("../" + profile + "-local/", import.meta.url), stdio: ["ignore", "pipe", "ignore"],
  }));
  const { url, publicKey } = validateP0Config({ url: status.API_URL, publicKey: status.PUBLISHABLE_KEY || status.ANON_KEY });
  const service = status.SERVICE_ROLE_KEY;
  assert.ok(service, "Lokaler Wartungsschlüssel fehlt.");
  const bucket = profile === "p1" ? "report-images-clean-p1" : "report-images";
  const jpeg = Buffer.from(readFileSync(new URL("./photo.base64", import.meta.url), "utf8").trim(), "base64");

  async function request(path, { token, method = "GET", body, contentType, prefer } = {}) {
    const headers = { apikey: publicKey };
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined) headers["Content-Type"] = contentType ?? "application/json";
    if (prefer) headers.Prefer = prefer;
    const response = await fetch(url + path, {
      method, headers, redirect: "error", body: contentType || body === undefined ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    return { status: response.status, data };
  }
  async function guest() {
    const result = await request("/auth/v1/signup", { method: "POST", body: {} });
    assert.ok([200, 201].includes(result.status), "Gastanmeldung: " + result.status);
    assert.ok(result.data.access_token);
    return { id: result.data.user.id, token: result.data.access_token };
  }
  const a = await guest(), b = await guest();
  assert.notEqual(a.id, b.id);
  const payload = { address: "Synthetischer Fundort", category: "Wilder Müll", amount: "Kleine Menge" };
  const reports = "/rest/v1/reports";
  const images = "/rest/v1/report_images";
  const insert = (g, fields = {}) => request(reports + "?select=id,report_number,status", {
    token: g.token, method: "POST", prefer: "return=representation", body: { ...payload, user_id: g.id, ...fields },
  });
  assert.equal((await insert(a, { user_id: b.id })).status, 403);
  assert.equal((await insert(a, { latitude: 49 })).status, 400);
  assert.equal((await insert(a, { latitude: 91, longitude: 11 })).status, 400);
  assert.equal((await insert(a, { status: "resolved" })).status, 403);

  const aReport = await insert(a), bReport = await insert(b);
  assert.equal(aReport.status, 201);
  assert.equal(bReport.status, 201);
  assert.equal(aReport.data[0].status, "submitted");
  assert.ok(aReport.data[0].report_number);
  if (profile === "p1") assert.match(aReport.data[0].report_number, /^TW-\d{4}-\d{6,}$/);
  const aid = aReport.data[0].id, bid = bReport.data[0].id;
  const ids = g => request(reports + "?select=id&order=id", { token: g.token });
  assert.deepEqual((await ids(a)).data, [{ id: aid }]);
  assert.deepEqual((await ids(b)).data, [{ id: bid }]);
  assert.ok([401, 403].includes((await request(reports + "?select=id")).status));
  assert.equal((await request(reports + "?id=eq." + bid, { token: a.token, method: "DELETE" })).status, 403);
  assert.equal((await request(reports + "?id=eq." + aid, { token: a.token, method: "PATCH", body: { user_id: b.id } })).status, 403);

  const media = (g, action, id, body) => request(
    "/functions/v1/report-media?action=" + action + (id === undefined ? "" : "&id=" + id),
    { token: g.token, method: "POST", body, contentType: body === undefined ? undefined : "image/jpeg" },
  );
  const object = (g, id) => g.id + "/" + id + "/photo.jpg";
  const sign = (g, path) => request("/storage/v1/object/sign/" + bucket + "/" + path, {
    token: g.token, method: "POST", body: { expiresIn: 60 },
  });
  assert.equal((await media(a, "upload", bid, jpeg)).status, 404);
  assert.equal((await media(b, "upload", aid, jpeg)).status, 404);
  assert.equal((await media(a, "upload", aid, Buffer.from("kein Bild"))).status, 422);
  assert.equal((await media(a, "upload", aid, Buffer.alloc(1572865))).status, 413);
  assert.ok([400, 403].includes((await request("/storage/v1/object/" + bucket + "/" + object(a, aid), {
    method: "POST", token: a.token, body: jpeg, contentType: "image/jpeg",
  })).status));
  assert.ok((await request("/storage/v1/object/upload/sign/" + bucket + "/" + object(a, aid), {
    method: "POST", token: a.token, body: {},
  })).status >= 400);
  assert.equal((await media(a, "upload", aid, jpeg)).status, 200);
  assert.equal((await media(b, "upload", bid, jpeg)).status, 200);
  assert.equal((await media(a, "upload", aid, jpeg)).status, 200);

  const aImages = await request(images + "?select=report_id,image_url,storage_bucket", { token: a.token });
  assert.deepEqual(aImages.data, [{ report_id: aid, image_url: object(a, aid), storage_bucket: bucket }]);
  assert.deepEqual((await request(images + "?select=report_id", { token: b.token })).data, [{ report_id: bid }]);
  assert.equal((await request(images, {
    method: "POST", token: a.token, body: { report_id: bid, image_url: object(a, aid) },
  })).status, 403);
  const ownLink = await sign(a, object(a, aid));
  assert.equal(ownLink.status, 200);
  assert.ok((await sign(a, object(b, bid))).status >= 400);
  assert.ok((await sign(b, object(a, aid))).status >= 400);
  assert.ok((await request("/storage/v1/object/public/" + bucket + "/" + object(a, aid))).status >= 400);
  const signed = new URL("/storage/v1" + ownLink.data.signedURL, url);
  assert.equal(signed.origin, url);
  const download = await fetch(signed);
  assert.equal(download.status, 200);
  const downloaded = Buffer.from(await download.arrayBuffer());
  assert.equal(downloaded.includes(Buffer.from("Exif\0\0")), false);
  assert.ok(jpeg.includes(Buffer.from("Exif\0\0")));

  assert.equal((await media(b, "delete", aid)).status, 200);
  assert.deepEqual((await ids(a)).data, [{ id: aid }]);
  assert.equal((await media(a, "sweep")).status, 401);
  // Simulate a committed delete marker followed by an interrupted request.
  assert.equal((await request(reports + "?id=eq." + aid, {
    method: "PATCH", token: service, body: { deleting_at: new Date().toISOString() },
  })).status, 204);
  assert.deepEqual((await ids(a)).data, []);
  assert.ok((await sign(a, object(a, aid))).status >= 400);
  assert.equal((await media(a, "upload", aid, jpeg)).status, 404);
  assert.equal((await media({ token: service }, "sweep")).status, 200);
  assert.equal((await media(a, "delete", aid)).status, 200);
  assert.ok((await fetch(signed)).status >= 400);
  assert.deepEqual((await request(reports + "?id=eq." + aid, { token: service })).data, []);
  assert.deepEqual((await request(images + "?report_id=eq." + aid, { token: service })).data, []);
  assert.deepEqual((await ids(b)).data, [{ id: bid }]);

  for (let run = 0; run < 3; run++) {
    const race = await insert(b);
    assert.equal(race.status, 201);
    const rid = race.data[0].id;
    const [, deletion] = await Promise.all([media(b, "upload", rid, jpeg), media(b, "delete", rid)]);
    assert.ok([200, 503].includes(deletion.status));
    assert.equal((await media(b, "resume")).status, 200);
    assert.deepEqual((await ids(b)).data, [{ id: bid }]);
    assert.ok((await sign({ token: service }, object(b, rid))).status >= 400);
  }
  assert.equal((await media(b, "delete", bid)).status, 200);
  assert.deepEqual((await ids(b)).data, []);
  assert.ok((await sign({ token: service }, object(b, bid))).status >= 400);

  const geocode = point => request("/functions/v1/reverse-geocode", { method: "POST", token: b.token, body: point });
  if (profile === "p1") assert.ok((await request("/rest/v1/rpc/consume_geocode_limit", {
    method: "POST", token: b.token, body: { p_user: a.id },
  })).status >= 400);
  assert.equal((await geocode({ lat: 91, lon: 11 })).status, 400);
  for (let i = 0; i < 10; i++) assert.equal((await geocode({ lat: 49.45, lon: 11.08 })).status, 200);
  assert.equal((await geocode({ lat: 49.45, lon: 11.08 })).status, 429);
  for (let i = 0; i < 4; i++) assert.equal((await insert(a)).status, 201);
  assert.equal((await insert(a)).status, 429);
});

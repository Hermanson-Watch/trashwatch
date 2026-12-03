import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const root = process.env.TRASHWATCH_BETA_STACK;
const cli = process.env.TRASHWATCH_SUPABASE_CLI || "supabase";
const origin = "http://127.0.0.1:8000";
const thumbnail = Buffer.from(readFileSync(new URL("../tests/photo.base64", import.meta.url), "utf8").trim(), "base64");

test("Isolierter Beta-Stack: Auth, Meldung, EXIF, Privatheit und vollständiges Löschen", {timeout: 60000}, async () => {
  assert.ok(root, "Lokales generiertes Beta-Verzeichnis fehlt.");
  const status = JSON.parse(execFileSync(cli, ["status", "--workdir", root, "-o", "json"], {
    stdio:["ignore","pipe","ignore"],
  }));
  const base = new URL(status.API_URL);
  const localHostname = new Set(["127.0.0.1", "localhost"]);
  assert.ok(localHostname.has(base.hostname) && base.protocol === "http:" && base.port === "54321");
  const key = status.PUBLISHABLE_KEY || status.ANON_KEY;
  const service = status.SERVICE_ROLE_KEY;
  assert.ok(key && service);
  const sql = query => execFileSync("docker", [
    "exec", "supabase_db_trashwatch-p3-beta", "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1", "-c", query,
  ], { encoding:"utf8" }).trim();

  async function call(path, { method = "GET", token, body, raw = false, headers: extra = {} } = {}) {
    const headers = { apikey:key, ...extra };
    if (token) headers.Authorization = "Bearer " + token;
    if (body !== undefined) headers["Content-Type"] = raw ? "image/jpeg" : "application/json";
    const response = await fetch(new URL(path, base), { method, headers, redirect:"error",
      body: body === undefined || raw ? body : JSON.stringify(body) });
    const data = response.headers.get("content-type")?.startsWith("image/jpeg")
      ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
    return { status:response.status, data, headers:response.headers };
  }
  async function account(allowed) {
    const credentials = { email: randomUUID() + "@example.test", password: randomUUID() + "!Aa9" };
    const made = await call("/auth/v1/admin/users", { method:"POST", token:service, headers:{apikey:service},
      body:{...credentials, email_confirm:true} });
    assert.ok([200,201].includes(made.status));
    const id = made.data.id;
    assert.match(id, /^[0-9a-f-]{36}$/);
    if (allowed) sql("insert into p0_private.beta_testers values ('" + id + "')");
    const login = await call("/auth/v1/token?grant_type=password", { method:"POST", body:credentials });
    assert.equal(login.status, 200, "Password login: " + (login.data?.error_code || login.status));
    return { id, token:login.data.access_token };
  }
  const access = user => call("/rest/v1/rpc/beta_can_access", { method:"POST", token:user.token, body:{} });
  const a = await account(true);
  const b = await account(true);
  const denied = await account(false);
  const media = (action, token, id, fields = {}) => call("/functions/v1/report-media?action=" + action + "&id=" + id,
    { method:"POST", token, ...fields });
  const payload = { address:"Synthetischer Fundort", category:"Wilder Müll", amount:"Kleine Menge",
    latitude:49.45, longitude:11.08, municipality:"Nürnberg", place_type:"public" };
  const submit = (user, owner = user.id) => call("/rest/v1/reports?select=id,report_number,status", {
    method:"POST", token:user.token, headers:{ Prefer:"return=representation" }, body:{ ...payload, user_id:owner },
  });
  assert.equal((await access(a)).data, true);
  assert.equal((await access(denied)).data, false);
  const guest = await call("/auth/v1/signup", { method:"POST", body:{} });
  assert.ok([400,403,422].includes(guest.status));
  assert.equal(guest.data?.access_token, undefined);
  const registration = await call("/auth/v1/signup", { method:"POST",
    body:{email:randomUUID() + "@example.test", password:randomUUID() + "!Aa9"} });
  assert.ok([400,403,422].includes(registration.status));
  assert.equal(registration.data?.access_token, undefined);
  assert.equal((await submit(denied)).status, 403);
  assert.equal((await submit(a, b.id)).status, 403);
  const saved = await submit(a);
  assert.equal(saved.status, 201);
  const { id, report_number, status: state } = saved.data[0];
  assert.match(report_number, /^TW-/);
  assert.equal(state, "submitted");
  assert.deepEqual((await call("/rest/v1/reports", {token:b.token})).data, []);
  const second = await submit(b);
  assert.equal(second.status, 201);
  const otherId = second.data[0].id;
  assert.notEqual(otherId, id);
  const ownIds = async user => (await call("/rest/v1/reports?select=id", {token:user.token})).data;
  assert.deepEqual(await ownIds(a), [{id}]);
  assert.deepEqual(await ownIds(b), [{id:otherId}]);
  assert.deepEqual(await ownIds(denied), []);
  assert.equal((await media("upload", a.token, id, { raw:true, body:thumbnail, headers:{Origin:"https://other.invalid"} })).status, 403);
  assert.equal((await media("upload", denied.token, id, { raw:true, body:thumbnail })).status, 403);
  assert.equal((await media("upload", b.token, id, { raw:true, body:thumbnail })).status, 404);
  assert.equal((await media("upload", a.token, id, { raw:true, body:thumbnail, headers:{Origin:origin} })).status, 200);
  assert.ok(thumbnail.includes(Buffer.from("P0-synthetic-fixture")));
  const photo = await media("read", a.token, id);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("cache-control"), "no-store");
  assert.ok(Buffer.isBuffer(photo.data) && !photo.data.includes(Buffer.from("P0-synthetic-fixture")));
  assert.equal((await media("read", b.token, id)).status, 404);
  assert.equal((await media("upload", b.token, otherId, {raw:true, body:thumbnail})).status, 200);
  assert.equal((await media("read", b.token, otherId)).status, 200);
  assert.equal((await media("read", a.token, otherId)).status, 404);
  assert.deepEqual((await call("/rest/v1/report_images?select=report_id", {token:b.token})).data, [{report_id:otherId}]);
  const storedObject = (user, reportId) => call("/storage/v1/object/authenticated/report-images/" +
    user.id + "/" + reportId + "/photo.jpg", {token:service, headers:{apikey:service}});
  assert.equal((await storedObject(a, id)).status, 200);
  assert.equal((await storedObject(b, otherId)).status, 200);
  const direct = await call("/storage/v1/object/sign/report-images/" + a.id + "/" + id + "/photo.jpg",
    { method:"POST", token:a.token, body:{expiresIn:600} });
  assert.ok(direct.status >= 400);
  const geo = token => call("/functions/v1/reverse-geocode", { method:"POST", token,
    body:{lat:49.45,lon:11.08}, headers:{Origin:origin} });
  assert.equal((await geo(denied.token)).status, 403);
  assert.equal((await geo(a.token)).status, 503, "Integrationstest ohne externen Geoapify-Schlüssel");
  assert.equal((await media("delete", b.token, id)).status, 200);
  assert.equal((await media("read", a.token, id)).status, 200);
  assert.equal((await media("delete", a.token, id)).status, 200);
  assert.equal((await media("delete", a.token, id)).status, 200);
  assert.equal((await media("read", a.token, id)).status, 404);
  assert.deepEqual(await ownIds(a), []);
  assert.deepEqual(await ownIds(b), [{id:otherId}]);
  assert.equal((await media("read", b.token, otherId)).status, 200);
  assert.equal((await media("delete", b.token, otherId)).status, 200);
  assert.equal((await media("read", b.token, otherId)).status, 404);
  assert.ok([400,404].includes((await storedObject(a, id)).status));
  assert.ok([400,404].includes((await storedObject(b, otherId)).status));
  for (const table of ["reports", "report_images", "storage.objects"]) {
    assert.equal(sql("select count(*) from " + table), "0");
  }
  sql("delete from p0_private.beta_testers where user_id='" + a.id + "'");
  assert.equal((await access(a)).data, false);
  assert.equal((await geo(a.token)).status, 403);
  // Restore tester only in disposable stack, then revoke the specific session.
  sql("insert into p0_private.beta_testers(user_id) values ('" + a.id + "')");
  assert.equal((await access(a)).data, true);
  const revoked = await call("/rest/v1/rpc/beta_revoke_current_session", {
    method:"POST", token:a.token, body:{}
  });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.data, true);
  assert.equal((await access(a)).data, false);
  assert.equal((await geo(a.token)).status, 403);
  assert.deepEqual((await call("/rest/v1/reports?select=id", {token:a.token})).data, []);
  const again = await call("/rest/v1/rpc/beta_revoke_current_session", {
    method:"POST", token:a.token, body:{}
  });
  assert.equal(again.data, false);
});

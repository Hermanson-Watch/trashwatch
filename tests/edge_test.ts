import assert from "node:assert/strict";
import { boundedBody, localEndpoint, RequestError } from "../p0-local/supabase/functions/_shared/http.ts";

const url = "http://127.0.0.1:54321/functions/v1/report-media";

Deno.test("Edge-Anfragegrenze verwirft einen zu großen Stream ohne Content-Length", async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(bytes); controller.close(); },
  });
  const request = new Request(url, { method: "POST", body: stream });
  await assert.rejects(() => boundedBody(request, 2),
    (error: unknown) => error instanceof RequestError && error.status === 413);
  const small = new Request(url, { method: "POST", body: bytes });
  assert.deepEqual(await boundedBody(small, 3), bytes);
});

Deno.test("Edge akzeptiert nur lokale Browser-Ursprünge und erwartete Methoden", async () => {
  const handler = localEndpoint(async () => ({ ok: true }));
  const local = "http://127.0.0.1:8000";
  const remote = "https://example.invalid";
  const preflight = await handler(new Request(url, { method: "OPTIONS", headers: { origin: local } }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), local);
  const denied = await handler(new Request(url, { method: "POST", headers: { origin: remote } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has("Access-Control-Allow-Origin"), false);
  assert.equal((await handler(new Request(url))).status, 405);
});

import { reverseGeocodeEndpoint } from "../p0-local/supabase/functions/_shared/geocode.ts";

function geoRequest(body: object, token = "synthetic-guest") {
  return new Request("http://127.0.0.1:54321/functions/v1/reverse-geocode", {
    method: "POST",
    headers: { authorization: "Bearer " + token },
    body: JSON.stringify(body),
  });
}

Deno.test("Geocoding verifiziert die Sitzung und gibt nur Koordinaten an den Anbieterersatz", async () => {
  const calls: unknown[] = [];
  const handle = reverseGeocodeEndpoint({
    authenticate: request => {
      calls.push("auth");
      if (request.headers.get("authorization") !== "Bearer synthetic-guest") {
        throw new RequestError(401, "Ungültige Sitzung.");
      }
      return Promise.resolve({ consumeLimit: () => {
        calls.push("limit:synthetic-guest");
        return Promise.resolve({ data: true, error: null });
      } });
    },
    lookup: point => {
      calls.push(point);
      return Promise.resolve("Testadresse");
    },
  });
  assert.equal((await handle(geoRequest({lat: 0, lon: 0}, "expired-fixture"))).status, 401);
  assert.deepEqual(calls, ["auth"]);
  calls.length = 0;
  const result = await handle(geoRequest({ lat: 90, lon: -180, user_id: "other-fixture", description: "synthetisch" }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { address: "Testadresse" });
  assert.deepEqual(calls, ["auth", "limit:synthetic-guest", { lat: 90, lon: -180 }]);
});

Deno.test("Geocoding blockiert den Anbieter bei ungültigen Koordinaten, abgelehntem Limit und RPC-Ausfall", async () => {
  let limits = 0;
  let lookups = 0;
  let outcome: { data: unknown; error: unknown } = { data: true, error: null };
  const handle = reverseGeocodeEndpoint({
    authenticate: () => Promise.resolve({ consumeLimit: () => {
      limits++;
      return Promise.resolve(outcome);
    } }),
    lookup: () => { lookups++; return Promise.resolve("Testadresse"); },
  });
  for (const point of [{ lat: "49", lon: 11 }, { lat: 91, lon: 11 }, { lat: 49, lon: -181 },
    { lat: Infinity, lon: 11 }, { lon: 0 }]) {
    assert.equal((await handle(geoRequest(point))).status, 400);
  }
  assert.equal(limits, 0);
  for (const data of [false, null, "true", 1]) {
    outcome = { data, error: null };
    assert.equal((await handle(geoRequest({ lat: 0, lon: 0 }))).status, 429);
  }
  outcome = { data: true, error: { code: "synthetic" } };
  assert.equal((await handle(geoRequest({ lat: 0, lon: 0 }))).status, 503);
  assert.equal(limits, 5);
  assert.equal(lookups, 0);
});

Deno.test("Geocoding bricht den Anbieterersatz beim Zeitlimit ab", async () => {
  let aborted = false;
  const handle = reverseGeocodeEndpoint({
    authenticate: () => Promise.resolve({
      consumeLimit: () => Promise.resolve({ data: true, error: null }),
    }),
    providerTimeoutMs: 10,
    lookup: (_point, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true });
    }),
  });
  assert.equal((await handle(geoRequest({ lat: 0, lon: 0 }))).status, 504);
  assert.equal(aborted, true);
});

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

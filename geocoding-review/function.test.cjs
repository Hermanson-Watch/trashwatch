const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "reverse-geocode/index.ts"), "utf8");
const code = stripTypeScriptTypes(source.replace(/^import .*?;\n/, ""));
const valid = '{"lat":0,"lon":0}';
const cases = [
  ["Normalfall", valid, 200, [1, 1, 1]],
  ["Positive Grenzen", '{"lat":90,"lon":180}', 200, [1, 1, 1], { lat: 90, lon: 180 }],
  ["Negative Grenzen, alternative Felder", '{"latitude":-90,"longitude":-180}', 200, [1, 1, 1], { lat: -90, lon: -180 }],
  ["Breitengrad außerhalb", '{"lat":90.001,"lon":0}', 400, [1, 0, 0]],
  ["Längengrad außerhalb", '{"lat":0,"lon":-180.001}', 400, [1, 0, 0]],
  ["Zahl als String", '{"lat":"0","lon":0}', 400, [1, 0, 0]],
  ["Nicht endliche Zahl", '{"lat":1e999,"lon":0}', 400, [1, 0, 0]],
  ["Fehlende Anmeldung", valid, 401, [0, 0, 0], { token: null }],
  ["Ungültige Anmeldung", valid, 401, [1, 0, 0], { token: "invalid" }],
  ["Limit erreicht", valid, 429, [1, 1, 0], { limited: true }],
  ["Limiterfehler", valid, 503, [1, 1, 0], { rpcError: true }],
  ["Fehlender API-Schlüssel", valid, 503, [1, 0, 0], { noKey: true }],
  ["Anbieterfehler", valid, 502, [1, 1, 1], { upstream: true }],
  ["Keine Adresse", valid, 404, [1, 1, 1], { empty: true }],
  ["Anbieter-Timeout", valid, 504, [1, 1, 1], { timeout: "fetch" }],
  ["Ungültiges JSON", "{", 400, [1, 0, 0]],
  ["JSON null", "null", 400, [1, 0, 0]],
  ["JSON-Array", "[]", 400, [1, 0, 0]],
  ["JSON-Skalar", "42", 400, [1, 0, 0]],
  ["Timeout beim Lesen der Antwort", valid, 504, [1, 1, 1], { timeout: "body" }],
  ["Netzwerkfehler ohne Timeout", valid, 500, [1, 1, 1], { networkError: true }],
];

for (const [label, body, status, expectedCalls, options = {}] of cases) {
  test(label, async () => {
    let handler;
    let authCalls = 0;
    let limiterCalls = 0;
    let providerCalls = 0;
    let providerRequest;
    let timeoutMs;
    const controller = new AbortController();
    const expire = (signal) => new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      queueMicrotask(() => controller.abort(new DOMException("Test timeout", "TimeoutError")));
    });

    vm.runInNewContext(code, {
      Deno: {
        serve: (fn) => { handler = fn; },
        env: { get: (name) => name === "GEOAPIFY_API_KEY" && options.noKey ? undefined : "synthetic" },
      },
      Response, URL,
      AbortSignal: { timeout: (ms) => { timeoutMs = ms; return controller.signal; } },
      createClient: () => ({
        auth: { getUser: async (token) => {
          authCalls++;
          return token === "test" ? { data: { user: { id: "synthetic-user" } } }
            : { data: { user: null }, error: true };
        } },
        rpc: async (name, args) => {
          limiterCalls++;
          return { data: !options.limited && name === "consume_geocode_limit" &&
            args.p_user === "synthetic-user", error: options.rpcError };
        },
      }),
      fetch: async (url, { signal }) => {
        providerCalls++;
        providerRequest = { url, signal };
        if (options.timeout === "fetch") return expire(signal);
        if (options.networkError) throw new TypeError("Synthetic network error");
        if (options.upstream) return new Response("", { status: 503 });
        if (options.timeout === "body") return { ok: true, json: () => expire(signal) };
        return Response.json({ features: options.empty ? [] : [{ properties: { formatted: "Testadresse" } }] });
      },
    });

    const token = Object.hasOwn(options, "token") ? options.token : "test";
    const headers = token ? { Authorization: "Bearer " + token } : {};
    const response = await handler(new Request("https://example.invalid", { method: "POST", headers, body }));
    assert.equal(response.status, status);
    assert.deepEqual([authCalls, limiterCalls, providerCalls], expectedCalls);
    if (providerRequest) {
      assert.equal(timeoutMs, 10000);
      assert.equal(providerRequest.signal, controller.signal);
      assert.equal(providerRequest.url.hostname, "api.geoapify.com");
      assert.equal(providerRequest.url.searchParams.get("lat"), String(options.lat ?? 0));
      assert.equal(providerRequest.url.searchParams.get("lon"), String(options.lon ?? 0));
    }
    const payload = await response.json();
    if (status === 200) assert.deepEqual(payload, { address: "Testadresse" });
    else assert.deepEqual(Object.keys(payload), ["error"]);
  });
}

import assert from "node:assert/strict";

const root = Deno.env.get("TRASHWATCH_BETA_STACK");
if (!root?.startsWith("/")) throw new Error("Absolute path to generated beta required.");
const project = "abcdefghijklmnopqrst";
const origin = "https://beta.trashwatch.workers.dev";
const actor = "00000000-0000-4000-8000-000000000001";
const payload = btoa(JSON.stringify({sub:actor,session_id:"00000000-0000-4000-8000-000000000002",
  iat:Math.floor(Date.now()/1000)})).replace(/=/g,"");
const tokenFixture = "aaa." + payload + ".mock";
const asset = actor + "/1/photo.jpg";
const sourcePhoto = Uint8Array.fromBase64((await Deno.readTextFile(new URL("../tests/photo.base64", import.meta.url))).trim());

Deno.test("Beta Edge-Handler mit synthetischen Auth-, Storage- und Geoapify-Antworten", async () => {
  const handlers: ((request: Request) => Promise<Response>)[] = [];
  let allowed = true;
  let activeReport = true;
  let photo: Uint8Array<ArrayBuffer> | undefined;
  let linked = false;
  let geoAllowed = true;
  let providerCalls = 0;
  let providerStatus = 200;
  const previous = { fetch: globalThis.fetch, serve: Deno.serve };
  const env = {
    BETA_APP_ORIGIN: origin, BETA_PROJECT_REF: project,
    SUPABASE_URL: "https://" + project + ".supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "synthetisch", GEOAPIFY_API_KEY: "synthetisch",
  };
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
  Deno.serve = ((handler: typeof handlers[number]) => { handlers.push(handler); }) as unknown as typeof Deno.serve;
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.hostname === "api.geoapify.com") {
      providerCalls++;
      assert.deepEqual([...url.searchParams.keys()].sort(), ["apiKey", "lang", "lat", "limit", "lon"]);
      assert.equal(url.searchParams.get("lat"), "49.45");
      if (providerStatus !== 200) return new Response(null, {status:providerStatus});
      return Response.json({ features:[{properties:{formatted:"Testweg, 90402 Nürnberg"}}] });
    }
    assert.equal(url.origin, env.SUPABASE_URL);
    if (url.pathname === "/auth/v1/user") {
      const token = req.headers.get("authorization");
      if (token === "Bearer " + tokenFixture) return Response.json({id:actor, is_anonymous:false});
      if (token === "Bearer beta-anon") return Response.json({id:actor, is_anonymous:true});
      return Response.json({message:"Invalid token"}, {status:401});
    }
    const route = url.pathname;
    if (route.endsWith("/beta_service_check")) return Response.json(allowed);
    if (route.endsWith("/beta_consume_geocode")) return Response.json(geoAllowed);
    if (route.endsWith("/p0_consume")) return Response.json(null);
    if (route.endsWith("/p0_attach_photo")) {
      linked = true;
      return Response.json(null);
    }
    if (route.endsWith("/reports")) return Response.json(activeReport ? [{id:1}] : []);
    if (route.endsWith("/report_images")) return Response.json(linked ? [{image_url:asset}] : []);
    if (route.startsWith("/storage/v1/object/") && route.endsWith(asset)) {
      if (req.method === "GET") return photo ? new Response(photo) : Response.json({}, {status:404});
      photo = new Uint8Array(await req.arrayBuffer());
      return Response.json({Key:"report-images/" + asset});
    }
    throw new Error("Unexpected synthetic route " + route);
  };
  try {
    await import("file://" + root + "/supabase/functions/report-media/index.ts");
    await import("file://" + root + "/supabase/functions/reverse-geocode/index.ts");
    const [media, geo] = handlers;
    assert.equal(handlers.length, 2);
    const edge = (action: string, token = tokenFixture, body?: Uint8Array<ArrayBuffer>) =>
      media(new Request("https://edge.invalid/?action=" + action + "&id=1", {method:"POST",
        headers:{authorization:"Bearer " + token, origin, "content-type":"image/jpeg"}, body}));
    const locate = (token = tokenFixture, body = '{"lat":49.45,"lon":11.08}') =>
      geo(new Request("https://edge.invalid/", {method:"POST", headers:{authorization:"Bearer " + token, origin}, body}));
    for (const handler of handlers) {
      const request = (method: string, originValue?: string) => new Request("https://edge.invalid/", {
        method, headers: originValue ? {origin:originValue} : undefined,
      });
      const preflight = await handler(request("OPTIONS",origin));
      assert.equal(preflight.status,204);
      assert.equal(preflight.headers.get("access-control-allow-origin"),origin);
      assert.equal(preflight.headers.get("access-control-allow-credentials"),null);
      assert.equal(preflight.headers.get("vary"),"Origin");
      const foreign = await handler(request("OPTIONS","https://beta.retired-fixture.workers.dev"));
      assert.equal(foreign.status,403);
      assert.equal(foreign.headers.get("access-control-allow-origin"),null);
      assert.equal((await handler(request("POST"))).status,401);
    }
    assert.equal((await edge("upload", "invalid", sourcePhoto)).status, 401);
    assert.equal((await edge("upload", "beta-anon", sourcePhoto)).status, 403);
    allowed = false;
    assert.equal((await edge("upload", tokenFixture, sourcePhoto)).status, 403);
    assert.equal((await locate()).status, 403);
    allowed = true;
    activeReport = false;
    assert.equal((await edge("read")).status, 404);
    activeReport = true;
    assert.equal((await edge("upload", tokenFixture, new Uint8Array([0,1,2]))).status, 422);
    assert.equal((await edge("upload", tokenFixture, sourcePhoto)).status, 200);
    const served = await edge("read");
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("cache-control"), "no-store");
    assert.ok(new TextDecoder().decode(sourcePhoto).includes("P0-synthetic-fixture"));
    assert.ok(!new TextDecoder().decode(await served.arrayBuffer()).includes("P0-synthetic-fixture"));
    assert.equal((await locate(tokenFixture, "null")).status, 400);
    assert.equal((await locate(tokenFixture, "{")).status, 400);
    geoAllowed = false;
    assert.equal((await locate()).status, 429);
    assert.equal(providerCalls, 0);
    geoAllowed = true;
    const geocoded = await locate();
    assert.equal(geocoded.status, 200);
    assert.deepEqual(await geocoded.json(), {address:"Testweg, 90402 Nürnberg"});
    providerStatus = 503;
    assert.equal((await locate()).status, 502);
    allowed = false;
    assert.equal((await edge("read")).status, 403);
  } finally {
    globalThis.fetch = previous.fetch;
    Deno.serve = previous.serve;
    for (const key of Object.keys(env)) Deno.env.delete(key);
  }
});

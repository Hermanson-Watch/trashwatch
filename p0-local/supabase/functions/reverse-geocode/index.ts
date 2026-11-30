import { authenticate, check } from "../_shared/local.ts";
import { boundedBody, localEndpoint, RequestError } from "../_shared/http.ts";

Deno.serve(localEndpoint(async (request) => {
  const { admin, actor } = await authenticate(request);
  const body = await boundedBody(request, 512);
  let point;
  try { point = JSON.parse(new TextDecoder().decode(body)); }
  catch { throw new RequestError(400, "Ungültige Koordinaten."); }
  const { lat, lon } = point ?? {};
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new RequestError(400, "Ungültige Koordinaten.");
  }
  check((await admin.rpc("p0_consume", { operation_name: "geocode", actor })).error);
  // Synthetic local response. No external requests and no geocoding credentials.
  return { address: "Teststraße, 90402 Nürnberg" };
}));

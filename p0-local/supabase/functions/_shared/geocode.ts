import { boundedBody, localEndpoint, RequestError } from "./http.ts";

type Point = { lat: number; lon: number };
type Dependencies = {
  authenticate: (request: Request) => Promise<{ consumeLimit: () => Promise<{ data: unknown; error: unknown }> }>;
  lookup: (point: Point, signal: AbortSignal) => Promise<string>;
  providerTimeoutMs?: number;
};

export function reverseGeocodeEndpoint({ authenticate, lookup, providerTimeoutMs = 10000 }: Dependencies) {
  return localEndpoint(async request => {
    const session = await authenticate(request);
    const bytes = await boundedBody(request, 512);
    let point: Partial<Point> | null;
    try { point = JSON.parse(new TextDecoder().decode(bytes)); }
    catch { throw new RequestError(400, "Ungültige Koordinaten."); }
    const { lat, lon } = point ?? {};
    if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) ||
        !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new RequestError(400, "Ungültige Koordinaten.");
    }
    const limit = await session.consumeLimit();
    if (limit.error) throw new RequestError(503, "Adresssuche vorübergehend nicht verfügbar.");
    if (limit.data !== true) throw new RequestError(429, "Limit für die Adresssuche erreicht.");
    const signal = AbortSignal.timeout(providerTimeoutMs);
    try {
      return { address: await lookup({ lat, lon }, signal) };
    } catch {
      if (signal.aborted) throw new RequestError(504, "Die Adresssuche hat zu lange gedauert.");
      throw new RequestError(503, "Adresssuche vorübergehend nicht verfügbar.");
    }
  });
}

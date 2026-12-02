import { authenticate } from "../_shared/local.ts";
import { reverseGeocodeEndpoint } from "../_shared/geocode.ts";
import { RequestError } from "../_shared/http.ts";

Deno.serve(reverseGeocodeEndpoint({
  authenticate: async request => {
    const { admin, actor } = await authenticate(request);
    if (!Deno.env.get("GEOAPIFY_API_KEY")) throw new RequestError(503, "Adresssuche nicht eingerichtet.");
    return { consumeLimit: async () => await admin.rpc("beta_consume_geocode", { actor }) };
  },
  lookup: async ({ lat, lon }, signal) => {
    const url = new URL("https://api.geoapify.com/v1/geocode/reverse");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lon));
    url.searchParams.set("lang", "de");
    url.searchParams.set("limit", "1");
    url.searchParams.set("apiKey", Deno.env.get("GEOAPIFY_API_KEY")!);
    const response = await fetch(url, { signal, redirect: "error" });
    if (!response.ok) throw new RequestError(502, "Adressdienst nicht verfügbar.");
    const result = await response.json();
    const address = result.features?.[0]?.properties?.formatted;
    if (typeof address !== "string" || !address.trim()) throw new RequestError(404, "Keine Adresse gefunden.");
    return address.slice(0, 350);
  },
}));

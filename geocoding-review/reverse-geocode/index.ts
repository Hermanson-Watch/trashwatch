import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const cors = {
  "Access-Control-Allow-Origin": "https://hermanson-watch.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }

  if (req.method !== "POST") {
    return reply({ error: "Methode nicht erlaubt" }, 405);
  }

  try {
    const token = req.headers.get("Authorization");
    if (!token?.startsWith("Bearer ")) {
      return reply({ error: "Anmeldung erforderlich" }, 401);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const { data: { user }, error: authError } =
      await admin.auth.getUser(token.slice(7));

    if (authError || !user) {
      return reply({ error: "Ungültige Sitzung" }, 401);
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return reply({ error: "Ungültiger JSON-Inhalt" }, 400);
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return reply({ error: "Ungültiger JSON-Inhalt" }, 400);
    }
    const lat = body.lat ?? body.latitude;
    const lon = body.lon ?? body.longitude;

    if (
      typeof lat !== "number" ||
      typeof lon !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      return reply({ error: "Ungültige Koordinaten" }, 400);
    }

    const key = Deno.env.get("GEOAPIFY_API_KEY");

    if (!key) {
      return reply({ error: "API nicht eingerichtet" }, 503);
    }

    const { data: allowed, error: limitError } =
      await admin.rpc("consume_geocode_limit", {
        p_user: user.id
      });

    if (limitError) {
      return reply({ error: "Limitprüfung fehlgeschlagen" }, 503);
    }

    if (allowed !== true) {
      return reply({ error: "Anfragelimit erreicht" }, 429);
    }

    const url = new URL(
      "https://api.geoapify.com/v1/geocode/reverse"
    );

    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lon));
    url.searchParams.set("lang", "de");
    url.searchParams.set("limit", "1");
    url.searchParams.set("apiKey", key);

    const signal = AbortSignal.timeout(10000);
    try {
      const response = await fetch(url, { signal });

      if (!response.ok) {
        return reply({ error: "Adressdienst nicht verfügbar" }, 502);
      }

      const result = await response.json();
      const address = result.features?.[0]?.properties?.formatted;

      if (!address) {
        return reply({ error: "Keine Adresse gefunden" }, 404);
      }

      return reply({ address });

    } catch (error) {
      if (signal.aborted && signal.reason?.name === "TimeoutError") {
        return reply({ error: "Zeitüberschreitung beim Adressdienst" }, 504);
      }
      throw error;
    }
  } catch {
    return reply({ error: "Adressermittlung fehlgeschlagen" }, 500);
  }
});

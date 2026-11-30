import { createClient } from "npm:@supabase/supabase-js@2.50.5";

import { RequestError } from "./http.ts";

const localHosts = new Set(["kong", "127.0.0.1", "localhost"]);

function localAdmin() {
  const url = new URL(Deno.env.get("SUPABASE_URL") ?? "");
  if (!localHosts.has(url.hostname)) throw new RequestError(503, "Nur für den lokalen Testbetrieb.");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new RequestError(503, "Lokaler Dienst nicht verfügbar.");
  return createClient(url.href, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function maintenanceAdmin(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token || request.headers.has("origin")) {
    throw new RequestError(401, "Wartungszugriff erforderlich.");
  }
  const admin = localAdmin();
  if (token !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    // Local CLI commands can generate distinct signatures for the same service role.
    const { data, error } = await admin.auth.getClaims(token);
    if (error || data?.claims.role !== "service_role") {
      throw new RequestError(401, "Wartungszugriff erforderlich.");
    }
  }
  return admin;
}

export async function authenticate(request: Request) {
  const admin = localAdmin();
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new RequestError(401, "Gastsitzung erforderlich.");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new RequestError(401, "Gastsitzung erforderlich.");
  return { admin, actor: data.user.id };
}

export function check(error: { code?: string } | null) {
  if (error?.code === "PT429") throw new RequestError(429, "Tageslimit erreicht. Bitte versuche es morgen erneut.");
  if (error?.code === "PT404") throw new RequestError(404, "Meldung nicht verfügbar.");
  if (error?.code === "PT409") throw new RequestError(409, "Fotozuordnung oder Löschstatus muss geprüft werden.");
  if (error) throw new RequestError(503, "Vorgang konnte nicht abgeschlossen werden. Bitte erneut versuchen.");
}

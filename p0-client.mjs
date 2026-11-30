const loopback = new Set(["127.0.0.1", "localhost"]);

export function localP0(hostname) {
  return loopback.has(hostname);
}

export function validateP0Config(config) {
  const url = new URL(config.url);
  if (!loopback.has(url.hostname) || url.protocol !== "http:" || url.port !== "54321" ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Die P0-Testumgebung erlaubt nur lokales Supabase.");
  }
  if (typeof config.publicKey !== "string" || !config.publicKey) {
    throw new Error("Der öffentliche lokale Schlüssel fehlt.");
  }
  return { url: url.origin, publicKey: config.publicKey };
}

export async function reportMedia(client, config, action, id, body) {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) throw new Error("Gastsitzung nicht verfügbar.");
  const url = new URL("/functions/v1/report-media", config.url);
  url.searchParams.set("action", action);
  if (id !== undefined) url.searchParams.set("id", id);
  const headers = { apikey: config.publicKey, Authorization: "Bearer " + data.session.access_token };
  if (body) headers["Content-Type"] = body.type;
  const response = await fetch(url, { method: "POST", headers, body, redirect: "error" });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error || "Vorgang konnte nicht abgeschlossen werden.");
  }
}

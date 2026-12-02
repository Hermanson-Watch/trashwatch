const productionRef = "bqhaddawiuvgrlvgkgqj";

export function betaConfig(config, locationUrl) {
  const page = new URL(locationUrl);
  const api = new URL(config.url);
  const local = ["127.0.0.1", "localhost"].includes(page.hostname) && page.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(api.hostname) && api.protocol === "http:" && api.port === "54321";
  const hosted = page.protocol === "https:" && api.protocol === "https:" &&
    /^[a-z0-9]{20}$/.test(config.projectRef) && config.projectRef !== productionRef &&
    api.host === config.projectRef + ".supabase.co";
  if ((!local && !hosted) || api.href !== api.origin + "/" ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publicKey ?? "")) {
    throw new Error("Ungültige Konfiguration für das getrennte Testprojekt.");
  }
  return { url: api.origin, publicKey: config.publicKey };
}

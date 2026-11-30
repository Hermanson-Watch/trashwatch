import { execFileSync } from "node:child_process";
import { validateP0Config } from "../p0-client.mjs";

const status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], {
  cwd: new URL("./", import.meta.url), stdio: ["ignore", "pipe", "ignore"],
}));
const { url, publicKey } = validateP0Config({ url: status.API_URL, publicKey: status.PUBLISHABLE_KEY || status.ANON_KEY });
if (!status.SERVICE_ROLE_KEY) throw new Error("Lokaler Wartungszugriff nicht verfügbar.");
const response = await fetch(url + "/functions/v1/report-media?action=sweep", {
  method: "POST",
  redirect: "error",
  headers: { apikey: publicKey, Authorization: "Bearer " + status.SERVICE_ROLE_KEY },
});
if (!response.ok) throw new Error("Lokaler Löschlauf fehlgeschlagen. HTTP " + response.status);
const result = await response.json();
console.log("Abgeschlossene lokale Löschungen:", result.completed);

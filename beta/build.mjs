import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = fileURLToPath(new URL("../", import.meta.url));
if (process.argv.length !== 3) throw new Error("Usage: node beta/build.mjs NEW_OUTPUT_DIRECTORY");
const out = resolve(process.argv[2]);
const read = path => readFile(join(root, path), "utf8");
const write = (path, contents) => writeFile(join(out, path), contents, { flag: "wx" });
function edit(source, pattern, replacement) {
  const result = source.replace(pattern, () => replacement);
  if (result === source) throw new Error("Expected source marker missing: " + pattern);
  return result;
}
const p0 = "p0-local/supabase";
await mkdir(out);
await mkdir(join(out, "web"));
await mkdir(join(out, "supabase"));
for (const name of ["trashwatch.css", "authority.mjs", "authority-regions.mjs", "authority-municipalities.mjs", "p0-client.mjs", "p0-photo.mjs"]) {
  await cp(join(root, name), join(out, "web", name));
}
await cp(join(root, "beta/browser-config.mjs"), join(out, "web", "browser-config.mjs"));
await cp(join(root, p0, "migrations"), join(out, "supabase/migrations"), { recursive: true });
await cp(join(root, p0, "functions"), join(out, "supabase/functions"), { recursive: true });
await cp(join(root, "beta/config.toml"), join(out, "supabase/config.toml"));
await write("supabase/migrations/20261202000000_beta.sql",
  (await Promise.all(["beta/access.sql", "geocoding-review/limiter.update.sql", "beta/limits.sql"].map(read))).join("\n"));
const functionPath = "supabase/functions/";
const overwrite = (path, contents) => writeFile(join(out, functionPath, path), contents);
await overwrite("reverse-geocode/index.ts", await read("beta/geoapify.ts"));
let http = await read(p0 + "/functions/_shared/http.ts");
http = edit(http, /^const localOrigins[^\n]+/, `const betaOrigin = Deno.env.get("BETA_APP_ORIGIN") ?? "";
const localOrigins = new Set([betaOrigin].filter(origin => {
  try {
    const url = new URL(origin);
    return url.origin === origin && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "8000"));
  } catch { return false; }
}));`);
http = edit(http, 'if (origin && !localOrigins.has(origin))', 'if (!localOrigins.size || (origin && !localOrigins.has(origin)))');
http = edit(http, '      return new Response(JSON.stringify(await handler(request)), { headers });', `      const result = await handler(request);
      if (result instanceof Blob) {
        headers.set("Content-Type", "image/jpeg");
        headers.set("X-Content-Type-Options", "nosniff");
        return new Response(result, { headers });
      }
      return new Response(JSON.stringify(result), { headers });`);
await overwrite("_shared/http.ts", http);
let auth = await read(p0 + "/functions/_shared/local.ts");
auth = edit(auth, '  if (!localHosts.has(url.hostname)) throw new RequestError(503, "Nur für den lokalen Testbetrieb.");', `  const ref = Deno.env.get("BETA_PROJECT_REF") ?? "";
  const local = ref === "local" && localHosts.has(url.hostname);
  const hosted = /^[a-z0-9]{20}$/.test(ref) && ref !== "bqhaddawiuvgrlvgkgqj" &&
    url.origin === "https://" + ref + ".supabase.co";
  if (!local && !hosted) throw new RequestError(503, "Getrenntes Testprojekt erforderlich.");`);
auth = edit(auth, '  return { admin, actor: data.user.id };', `  if (data.user.is_anonymous) throw new RequestError(403, "Kein Zugang zur Testversion.");
  const claims = JSON.parse(new TextDecoder().decode(
    Uint8Array.from(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      c => c.charCodeAt(0))));
  if (typeof claims.session_id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(claims.session_id) ||
      !Number.isInteger(claims.iat) || claims.sub !== data.user.id) {
    throw new RequestError(403, "Ungültige Testsitzung.");
  }
  const access = await admin.rpc("beta_service_check", {
    actor: data.user.id, session_id: claims.session_id, issued_at: claims.iat
  });
  if (access.error || access.data !== true) throw new RequestError(403, "Kein Zugang zur Testversion.");
  return { admin, actor: data.user.id };`);
await overwrite("_shared/local.ts", auth);
let geocode = await read(p0 + "/functions/_shared/geocode.ts");
geocode = edit(geocode, '    } catch {\n      if (signal.aborted)', '    } catch (error) {\n      if (signal.aborted)');
geocode = edit(geocode, '      throw new RequestError(503, "Adresssuche vorübergehend nicht verfügbar.");\n    }',
  '      if (error instanceof RequestError) throw error;\n      throw new RequestError(503, "Adresssuche vorübergehend nicht verfügbar.");\n    }');
await overwrite("_shared/geocode.ts", geocode);

let media = await read(p0 + "/functions/report-media/index.ts");
media = edit(media, '  if (action !== "upload") throw new RequestError(400, "Unbekannter Vorgang.");', '');
media = edit(media, '  if (request.headers.get("content-type") !== "image/jpeg")', `  if (action === "read") {
    const linked = await admin.from("report_images").select("image_url").eq("report_id", id).maybeSingle();
    check(linked.error);
    if (!linked.data || linked.data.image_url !== actor + "/" + id + "/photo.jpg") {
      throw new RequestError(404, "Foto nicht verfügbar.");
    }
    const photo = await uploadBucket.download(linked.data.image_url);
    if (photo.error) throw new RequestError(503, "Foto konnte nicht geladen werden.");
    if (!photo.data || photo.data.size > PHOTO_LIMIT) throw new RequestError(404, "Foto nicht verfügbar.");
    return photo.data;
  }
  if (action !== "upload") throw new RequestError(400, "Unbekannter Vorgang.");
  if (request.headers.get("content-type") !== "image/jpeg")`);
await overwrite("report-media/index.ts", media);
let browserMedia = await read("p0-client.mjs");
browserMedia = edit(browserMedia, '    throw new Error(result?.error || "Vorgang konnte nicht abgeschlossen werden.");\n  }',
  '    throw new Error(result?.error || "Vorgang konnte nicht abgeschlossen werden.");\n  }\n  return response;');
await writeFile(join(out, "web/p0-client.mjs"), browserMedia);

let page = await read("index.html");
page = edit(page, "<body>", `<body>
<main id="betaGate">
  <form id="betaLogin" class="report">
    <h1>TrashWatch · Private Testversion</h1>
    <label for="betaEmail">E-Mail</label><input id="betaEmail" type="email" autocomplete="username" required>
    <label for="betaPassword">Passwort</label><input id="betaPassword" type="password" autocomplete="current-password" required>
    <button class="primary" id="betaSubmit" type="submit" disabled>Anmelden</button>
    <p id="betaStatus" role="status"></p>
  </form>
</main>
<div id="betaShell" hidden>`);
page = edit(page, '<script type="module">', `</div>
<script type="module">`);
page = edit(page, 'import { localP0, reportMedia, validateP0Config } from "./p0-client.mjs";',
  'import { reportMedia } from "./p0-client.mjs";\nimport { betaConfig } from "./browser-config.mjs";');
page = edit(page, /\/\/ BEGIN LOCAL CONNECTION[\s\S]*?\/\/ END LOCAL CONNECTION/, await read("beta/browser-connection.js"));
page = edit(page, /if\(!sessionData\.session\)\{const login=await client\.auth\.signInAnonymously\(\);[^}]+\}/,
  'if(!sessionData.session)throw new Error("Bitte erneut anmelden.");');
page = edit(page, 'if(!data.session){({data,error}=await client.auth.signInAnonymously());if(error)throw error}',
  'if(!data.session)throw new Error("Bitte erneut anmelden.");');
page = page.replace("Gastanmeldung wird vorbereitet", "Testsitzung wird geprüft");
page = page.replace('msg("Lokale Testumgebung konnte nicht geladen werden.");', '$("betaStatus").textContent = "Testumgebung konnte nicht geladen werden.";');
const info = page.indexOf('<section id="infoView"');
const infoEnd = page.indexOf("</section>", info);
if (info < 0 || infoEnd < 0) throw new Error("Info view missing");
page = page.slice(0, infoEnd) + '<button id="betaLogout" class="secondary" type="button">Abmelden</button><p id="betaLogoutStatus" role="status"></p>' + page.slice(infoEnd);
page = edit(page, / for\(const image of images\)\{[^\n]+/, ` for (const image of images) {
   if (token !== listToken) return;
   if (image.storage_bucket !== "report-images" || image.image_url !== uid + "/" + r.id + "/photo.jpg") continue;
   const photo = await reportMedia(client, p0Config, "read", r.id);
   const body = await photo.blob();
   if (token !== listToken) return;
   const url = URL.createObjectURL(body);
   betaPhotoUrls.add(url);
   const img = document.createElement("img");
   img.src = url;
   img.alt = "Foto zur Müllmeldung";
   const zoom = document.createElement("button");
   zoom.type = "button";
   zoom.setAttribute("aria-label", "Meldungsfoto vergrößern");
   zoom.append(img);
   zoom.onclick = () => enlargePhoto(url);
   card.append(zoom);
 }`);
page = edit(page, 'let listToken=0, offset=0;', `const betaPhotoUrls = new Set();
function clearBetaPhotos() {
  const dialog = $("photoDialog");
  if (dialog.open) dialog.close();
  for (const url of betaPhotoUrls) URL.revokeObjectURL(url);
  betaPhotoUrls.clear();
}
let listToken=0, offset=0;`);
page = edit(page, 'async function loadMine(append=false){', 'async function loadMine(append=false){\n if (!append) clearBetaPhotos();');
page = edit(page, 'else { ++listToken; $("reportList").replaceChildren(); }', 'else { ++listToken; clearBetaPhotos(); $("reportList").replaceChildren(); }');
page = page.replace("Gastmeldungen sind an diesen Browser gebunden. Beim Löschen der Browserdaten kann der Zugriff verloren gehen.",
  "Deine Testmeldungen sind deinem Testkonto zugeordnet.");
page = page.replace("deiner Gastsitzung", "deinem Testkonto").replaceAll("in diesem Browser vorhanden", "in deinem Testkonto vorhanden");
page = edit(page, "<head>", `<head>
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' https://*.supabase.co http://localhost:54321 http://127.0.0.1:54321; form-action 'none'; base-uri 'none'">`);
const moduleMatch = page.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!moduleMatch) throw new Error("App module missing");
await write("web/app.mjs", moduleMatch[1]);
page = edit(page, moduleMatch[0], '<script type="module" src="./app.mjs"></script>');
if (moduleMatch[1].includes("signInAnonymously") || moduleMatch[1].includes("createSignedUrl")) throw new Error("Guest login leaked into beta");
await write("web/index.html", page);

const require = createRequire(join(root, "p0-local/package.json"));
const { build } = require("esbuild");
await build({
  stdin: { contents: 'export { createClient } from "@supabase/supabase-js";', resolveDir: join(root, "p0-local") },
  outfile: join(out, "web/p0-sdk.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  legalComments: "eof",
});

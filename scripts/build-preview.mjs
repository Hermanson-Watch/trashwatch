import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = name => readFile(new URL(name, root), "utf8");
const [page, css, photoModule, authorityModule, municipalities, regions, adapter] = await Promise.all([
  read("index.html"), read("trashwatch.css"), read("p0-photo.mjs"), read("authority.mjs"), read("authority-municipalities.mjs"), read("authority-regions.mjs"), read("scripts/preview-adapter.js"),
]);
function replace(text, pattern, value) {
  const result = text.replace(pattern, () => value);
  if (result === text) throw new Error("Vorschau konnte nicht aus den Anwendungsdateien erstellt werden: " + pattern);
  return result;
}

let html = replace(page, "<head>", `<head>
<!-- Eigenständige Demo · erzeugt mit node scripts/build-preview.mjs -->
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'none'; form-action 'none'; base-uri 'none'">`);
html = replace(html, "<title>TrashWatch 0.10</title>", "<title>TrashWatch · Interaktive Vorschau</title>");
html = replace(html, '<link rel="stylesheet" href="./trashwatch.css">', "<style>\n" + css + "</style>");
html = replace(html, '<script type="module">', "<script>\n(async () => {");
html = replace(html, /import \{ localP0[^\n]+\nimport \{ photoInputAllowed[^\n]+\n/, photoModule.replace(/^export /gm, ""));
html = replace(html, /import \{ addressLocality[^\n]+\n/, [municipalities, regions, authorityModule].join("\n").replace(/^import .*\n/gm, "").replace(/^export /gm, ""));
html = replace(html, "const previewMode = false;", "const previewMode = true;");
html = replace(html, /\/\/ BEGIN LOCAL LOCATION[\s\S]*?\/\/ END LOCAL LOCATION/, "");
html = replace(html, /\/\/ BEGIN LOCAL CONNECTION[\s\S]*?\/\/ END LOCAL CONNECTION/, adapter);
html = replace(html, "</script>", "})();\n</script>");
html = replace(html, "GPS-Standort erfassen", "Beispielstandort erfassen");
html = replace(html, "Beispielstandort erfassen</button>", `Beispielstandort erfassen</button>
          <button type="button" class="secondary" id="demoDenyGps">Standortfreigabe verweigern (simuliert)</button>`);
html = replace(html, "Adresse ermitteln (Geoapify)", "Beispieladresse übernehmen");
html = replace(html, /(<small id="reverseNotice" hidden>)[^<]+/, '<small id="reverseNotice" hidden>Die Vorschau verwendet eine synthetische Adresse.');
html = replace(html, 'id="photo" type="file"', 'id="photo" hidden type="file"');
html = replace(html, "Kamera oder Galerie · JPG, PNG oder WebP bis 10 MB", "Synthetisches Beispielfoto");
html = replace(html, '<label for="photo">', '<p class="photo-label">');
html = replace(html, 'Foto hinzufügen</label>', 'Beispielfoto</p>');
await writeFile(new URL("trashwatch-vorschau.html", root), html);

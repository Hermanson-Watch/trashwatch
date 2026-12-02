const municipalWaste = "https://www.nuernberg.de/internet/abfallwirtschaft/wilder_muell.html";
const environment = "https://www.nuernberg.de/internet/umweltamt/umwelttelefon.html";
const normalise = value => String(value ?? "").trim().toLowerCase().normalize("NFC").replace(/\s+/gu, " ");

const nuremberg = {
  municipalities: new Set(["nürnberg", "nuernberg", "nurnberg", "stadt nürnberg", "stadt nuernberg", "stadt nurnberg"]),
  districts: new Set(["kreisfreie stadt", "kreisfreie stadt nürnberg", "kreisfreie stadt nuernberg", "kreisfreie stadt nurnberg"]),
  postalCodes: new Set(("90402 90403 90408 90409 90411 90419 90425 90427 90429 90431 " +
    "90439 90441 90443 90449 90451 90453 90455 90459 90461 90469 90471 90473 90475 90478 90480 90482 90489 90491").split(" ")),
  byPlace: new Map([
    ["public", { name: "ASN – Abfallwirtschaftsbetrieb Stadt Nürnberg", phone: "0911 231-5911", url: municipalWaste }],
    ["park", { name: "SÖR – Servicebetrieb Öffentlicher Raum", phone: "0911 231-7637", url: municipalWaste }],
    ["private", { name: "Umweltamt Nürnberg", phone: "0911 231-2304", url: environment }],
    ["forest", { name: "Umweltamt Nürnberg", phone: "0911 231-2304", url: environment }],
  ]),
  hazardousWaste: { name: "Umwelttelefon des Umweltamts Nürnberg", phone: "0911 231-2304", url: environment },
};
const regions = [nuremberg];
const emergencyNote = "Bei akuter Gefahr 112 anrufen. Abstand halten und den Abfall nicht berühren.";
const emergencySource = "https://www.nuernberg.de/internet/feuerwehr/notruf.html";

// Accept only an unambiguous locality segment such as “90402 Nürnberg”.
export function addressLocality(address) {
  const segments = String(address ?? "").split(",");
  const candidates = segments.map(segment => segment.trim().match(/^(\d{5})\s+([^\d]+)$/u)).filter(Boolean);
  if (candidates.length > 1) return { ambiguous: true };
  if (!candidates.length) return null;
  const [, postalCode, municipality] = candidates[0];
  return { postalCode, municipality };
}

export function suggestAuthority({ municipality, postalCode, district, address, category, placeType, danger }) {
  const hazardous = category === "Gefahrstoffe";
  const safety = danger || hazardous ? { advisory: emergencyNote, advisoryUrl: emergencySource } : {};
  const unclear = message => ({ authority: null, message, ...safety });
  if (danger) return unclear("Zuständigkeit bei möglicher Gefahr bitte direkt klären.");

  const city = normalise(municipality);
  const region = regions.find(entry => entry.municipalities.has(city));
  const addressPlace = addressLocality(address);
  const post = normalise(postalCode);
  const county = normalise(district);
  if (!city) return unclear("Bitte Stadt oder Gemeinde prüfen und eintragen.");
  if (!region) return unclear("Für diese Gemeinde ist noch keine Meldestelle hinterlegt.");
  if ((post && !region.postalCodes.has(post)) ||
      (addressPlace && (addressPlace.ambiguous || !region.municipalities.has(normalise(addressPlace.municipality)) ||
        !region.postalCodes.has(addressPlace.postalCode) || (post && post !== addressPlace.postalCode))) ||
      (county && !region.districts.has(county))) {
    return unclear("Die Ortsangaben passen nicht eindeutig zur Stadt Nürnberg. Bitte Gemeinde, PLZ und Landkreis prüfen.");
  }
  const authority = region.byPlace.get(placeType);
  if (!authority) return unclear("Bitte Fundortart auswählen oder Zuständigkeit vor Ort klären.");

  if (hazardous) {
    return { authority: region.hazardousWaste, message: "Anlaufstelle zur Klärung bei vermuteten Gefahrstoffen.",
      ...safety };
  }
  return { authority, message: category ? "" : "Vorläufiger Vorschlag nach Fundort. Die Müllart kann ihn ändern." };
}

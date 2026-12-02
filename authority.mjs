import { districtMunicipalities } from "./authority-municipalities.mjs";
import { areas, cityMunicipalities, municipalPublicContacts } from "./authority-regions.mjs";

const normalise = value => String(value ?? "").trim().toLowerCase().normalize("NFC")
  .replace(/[äöüß]/gu, char => ({ ä: "ae", ö: "oe", ü: "ue", ß: "ss" })[char])
  .replace(/[‐‑–]/gu, "-").replace(/\s+/gu, " ");
const localityKey = value => normalise(value).replace(/^(stadt|markt|gemeinde) /u, "");
const municipalities = [...cityMunicipalities, ...districtMunicipalities].map(([ags, name, codes, ...aliases]) => ({
  ags, area: areas.get(ags.slice(0, 5)), postalCodes: new Set(codes ? codes.split(" ") : []),
  names: new Set([name, ...aliases, ...(ags === "09564000" ? ["Nurnberg"] : [])].map(localityKey)),
}));

function districtMatches(area, county) {
  if (area.type === "district") return county.replace(/^landkreis /u, "") === normalise(area.name);
  return county === "kreisfreie stadt" ||
    county === "kreisfreie stadt " + normalise(area.name) ||
    county === "stadt " + normalise(area.name) ||
    (area.name === "Nürnberg" && county === "kreisfreie stadt nurnberg");
}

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

  const city = localityKey(municipality);
  const addressPlace = addressLocality(address);
  const post = normalise(postalCode);
  const county = normalise(district);
  if (!city) return unclear("Bitte Stadt oder Gemeinde prüfen und eintragen.");
  const named = municipalities.filter(entry => entry.names.has(city));
  if (!named.length) return unclear("Für diese Gemeinde ist noch keine Meldestelle hinterlegt.");
  if (addressPlace?.ambiguous || (post && addressPlace && post !== addressPlace.postalCode)) {
    return unclear("Die Ortsangaben sind widersprüchlich. Bitte Adresse, Gemeinde und PLZ prüfen.");
  }
  const suppliedPost = post || addressPlace?.postalCode || "";
  const matches = named.filter(entry =>
    (!county || districtMatches(entry.area, county)) &&
    (!addressPlace || entry.names.has(localityKey(addressPlace.municipality))) &&
    (!suppliedPost || entry.postalCodes.has(suppliedPost)) &&
    (suppliedPost || (county && county !== "kreisfreie stadt") ||
      (entry.area.type === "city" && !entry.area.needsLocationEvidence)));
  if (matches.length !== 1) {
    return unclear("Die Ortsangaben sind nicht eindeutig. Bitte Gemeinde, PLZ und Landkreis prüfen.");
  }
  if (!["public", "park", "private", "forest"].includes(placeType)) {
    return unclear("Bitte Fundortart auswählen oder Zuständigkeit vor Ort klären.");
  }

  const { ags, area } = matches[0];
  const provisional = category ? "" : "Vorläufiger Vorschlag nach Fundort. Die Müllart kann ihn ändern.";
  if (area.type === "district") {
    const localContact = ["public", "park"].includes(placeType) && !hazardous && category !== "Bauschutt"
      ? municipalPublicContacts.get(ags) : null;
    if (localContact) return { authority: localContact, message: provisional };
    return {
      authority: area.clarification,
      message: "Anlaufstelle zur Klärung. Die konkrete Zuständigkeit kann bei der Gemeinde oder einer anderen Stelle liegen.",
      ...safety,
    };
  }
  if (hazardous) {
    return { authority: area.hazardous, message: "Anlaufstelle zur Klärung bei vermuteten Gefahrstoffen.", ...safety };
  }
  return { authority: area.byPlace[placeType], message: provisional };
}

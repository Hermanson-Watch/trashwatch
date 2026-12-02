const contact = (name, phone, url) => ({ name, phone, url });
const municipalWaste = "https://www.nuernberg.de/internet/abfallwirtschaft/wilder_muell.html";
const environment = "https://www.nuernberg.de/internet/umweltamt/umwelttelefon.html";
const nurembergEnvironment = contact("Umweltamt Nürnberg", "0911 231-2304", environment);
const fuerthEnvironment = contact("Stadt Fürth – Abfallrecht", "0911 974-1497",
  "https://www.fuerth.de/service-fuerther-rathaus/aemter-von-a-bis-z/detail/umwelt-und-staedtische-forste-311814/");
const erlangenEnvironment = contact("Stadt Erlangen – Amt für Umweltschutz und Energiefragen", "09131 86-3363",
  "https://erlangen.de/aktuelles/abfallwegweiser");
const schwabachEnvironment = contact("Stadt Schwabach – Umweltschutzamt", "09122 860-341",
  "https://www.schwabach.de/de/umweltschutzamt/10168-umweltschutzamt.html");
const fuerthPublic = contact("Stadt Fürth – Mängelmelder", "0911 974-1211",
  "https://www.fuerth.de/service-fuerther-rathaus/dienstleistungen/detail/oeffentlicher-raum-meldung-eines-schadens-bei-der-gemeinde-50574/");
const schwabachPublic = contact("Stadt Schwabach – Mängelmelder / Umweltschutzamt", "09122 860-341",
  "https://www.schwabach.de/de/politik/amt-fuer-personal-und-organisation/buergermeister-und-presseamt/dienstleistungen-des-buergermeister-und-presseamt/12880-maengelmelder.html");

export const cityMunicipalities = [
  ["09562000", "Erlangen", "91052 91054 91056 91058"],
  ["09563000", "Fürth", "90762 90763 90765 90766 90768"],
  ["09564000", "Nürnberg", "90402 90403 90408 90409 90411 90419 90425 90427 90429 90431 " +
    "90439 90441 90443 90449 90451 90453 90455 90459 90461 90469 90471 90473 90475 90478 90480 90482 90489 90491"],
  ["09565000", "Schwabach", "91126"],
];

// The five-digit key identifies the Kreis. Municipalities reference it through their AGS.
export const areas = new Map([
  ["09562", { type: "city", name: "Erlangen",
    byPlace: { public: erlangenEnvironment, park: erlangenEnvironment, private: erlangenEnvironment, forest: erlangenEnvironment },
    hazardous: erlangenEnvironment }],
  ["09563", { type: "city", name: "Fürth", needsLocationEvidence: true,
    byPlace: { public: fuerthPublic, park: fuerthPublic, private: fuerthEnvironment, forest: fuerthEnvironment },
    hazardous: fuerthEnvironment }],
  ["09564", { type: "city", name: "Nürnberg",
    byPlace: {
      public: contact("ASN – Abfallwirtschaftsbetrieb Stadt Nürnberg", "0911 231-5911", municipalWaste),
      park: contact("SÖR – Servicebetrieb Öffentlicher Raum", "0911 231-7637", municipalWaste),
      private: nurembergEnvironment,
      forest: nurembergEnvironment,
    },
    hazardous: contact("Umwelttelefon des Umweltamts Nürnberg", "0911 231-2304", environment) }],
  ["09565", { type: "city", name: "Schwabach",
    byPlace: { public: schwabachPublic, park: schwabachPublic, private: schwabachEnvironment, forest: schwabachEnvironment },
    hazardous: schwabachEnvironment }],
  ["09572", { type: "district", name: "Erlangen-Höchstadt",
    clarification: contact("Landratsamt Erlangen-Höchstadt – Umweltamt / Abfallrecht", "09193 20-1717",
      "https://www.erlangen-hoechstadt.de/B%C3%BCrgerservice/Dienstleistungen-A-Z/Abfallrecht.php?FID=4237.1003.1&ModID=10") }],
  ["09573", { type: "district", name: "Fürth",
    clarification: contact("Landratsamt Fürth – Abfallrecht (Vermittlung)", "0911 9773-0",
      "https://www.bayernportal.de/dokumente/leistung/04775761435?behoerde=71441261686&gemeinde=5089438962251&plz=90617") }],
  ["09574", { type: "district", name: "Nürnberger Land",
    clarification: contact("Landratsamt Nürnberger Land – Abfallrecht (Vermittlung)", "09123 950-0",
      "https://www.nuernberger-land.de/landratsamt/aufgaben-organisation/organigramm/sg-38-abfallwirtschaft") }],
]);

export const municipalPublicContacts = new Map([
  ["09573134", contact("Stadt Zirndorf – Mängelmeldung (Rathaus)", "0911 9600-0",
    "https://www.zirndorf.de/rathaus-service/buergerservice/maengelmeldung")],
  ["09574138", contact("Stadt Lauf an der Pegnitz – Schadens- und Mängelmelder (Rathaus)", "09123 184-0",
    "https://lauf.de/schadensmelder")],
]);

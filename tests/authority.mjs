import assert from "node:assert/strict";
import { test } from "node:test";
import { addressLocality, suggestAuthority } from "../authority.mjs";
import { districtMunicipalities } from "../authority-municipalities.mjs";

const pilot = {
  municipality: "Nürnberg", postalCode: "90402", district: "", category: "Wilder Müll",
  placeType: "public", danger: false,
};
const decide = overrides => suggestAuthority({ ...pilot, ...overrides });

for (const [label, fields, name, phone] of [
  ["Straße / öffentliche Fläche", {}, /^ASN/, "0911 231-5911"],
  ["Park und Sperrmüll", { placeType: "park", category: "Sperrmüll" }, /^SÖR/, "0911 231-7637"],
  ["Privatgrundstück und Bauschutt", { placeType: "private", category: "Bauschutt" }, /Umweltamt/, "0911 231-2304"],
  ["Wald und Elektroschrott", { placeType: "forest", category: "Elektroschrott" }, /Umweltamt/, "0911 231-2304"],
  ["Gefahrstoffe ohne akute Gefahr", { category: "Gefahrstoffe" }, /Umwelttelefon/, "0911 231-2304"],
  ["Schreibvariante und Kreisfreiheit", { municipality: " STADT NUERNBERG ", district: "kreisfreie Stadt Nürnberg" }, /^ASN/, "0911 231-5911"],
  ["Gemeinde ohne optionale Angaben", { postalCode: "" }, /^ASN/, "0911 231-5911"],
]) {
  test(label, () => {
    const { authority } = decide(fields);
    assert.match(authority.name, name);
    assert.equal(authority.phone, phone);
    const url = new URL(authority.url);
    assert.equal(url.origin, "https://www.nuernberg.de");
    assert.equal(url.search, "");
  });
}

for (const [label, fields] of [
  ["PLZ allein", { municipality: "" }],
  ["Nicht unterstützte Gemeinde trotz Nürnberger PLZ", { municipality: "Fürth" }],
  ["Widerspruch Landkreis Nürnberger Land", { district: "Nürnberger Land" }],
  ["Nicht belegte 904xx-PLZ", { postalCode: "90499" }],
  ["Ungültige PLZ", { postalCode: "9040" }],
  ["Widerspruch zur Ortsangabe der Adresse", { address: "Beispielweg, 90762 Fürth" }],
  ["Widerspruch zwischen PLZ-Feld und Adresse", { address: "Beispielweg, 90403 Nürnberg" }],
  ["Mehrdeutige Adressbestandteile", { address: "90402 Nürnberg, 90762 Fürth" }],
  ["Unbekannte Fundortart", { placeType: "unknown" }],
  ["Gefahrstoffe mit unbekannter Fundortart", { category: "Gefahrstoffe", placeType: "" }],
]) {
  test(label, () => {
    const result = decide(fields);
    assert.equal(result.authority, null);
    assert.ok(result.message);
  });
}

test("Gefahr hat Vorrang auch ohne klare Ortsangaben", () => {
  for (const fields of [{ danger: true }, { danger: true, municipality: "" }, { category: "Gefahrstoffe", municipality: "Fürth" }]) {
    const result = decide(fields);
    assert.equal(result.authority, null);
    assert.match(result.advisory, /Bei akuter Gefahr 112/);
  }
});

test("Formatierte Adresse und provisorische Zuständigkeit", () => {
  assert.deepEqual(addressLocality("Beispielweg 5, 90402 Nürnberg, Deutschland"),
    { postalCode: "90402", municipality: "Nürnberg" });
  assert.equal(addressLocality("Am Beispielschild"), null);
  assert.match(decide({ category: "" }).message, /Vorläufig/);
});

const districts = new Map([
  ["09572", ["Erlangen-Höchstadt", "09193 20-1717", 25]],
  ["09573", ["Fürth", "0911 9773-0", 14]],
  ["09574", ["Nürnberger Land", "09123 950-0", 27]],
]);

test("Kreisverzeichnis enthält alle 66 Gemeinden mit eindeutigen AGS und belegter Orts-PLZ", () => {
  assert.equal(new Set(districtMunicipalities.map(([ags]) => ags)).size, 66);
  for (const [prefix, [, , count]] of districts) {
    assert.equal(districtMunicipalities.filter(([ags]) => ags.startsWith(prefix)).length, count);
  }
  for (const [ags, , postalCode] of districtMunicipalities) {
    assert.match(ags, /^\d{8}$/);
    assert.match(postalCode, /^\d{5}$/);
  }
});

for (const [ags, municipality, postalCode] of districtMunicipalities) {
  const [county, phone] = districts.get(ags.slice(0, 5));
  test("Kreiszuordnung und PLZ-Prüfung · " + municipality, () => {
    const fields = { municipality, postalCode, placeType: "forest", category: "Bauschutt" };
    for (const input of [fields, { ...fields, district: "Landkreis " + county }, { ...fields, postalCode: "", district: county }]) {
      const result = decide(input);
      assert.match(result.authority.name, new RegExp("^Landratsamt " + county));
      assert.equal(result.authority.phone, phone);
      assert.match(result.authority.url, /^https:\/\//);
      assert.match(result.message, /zur Klärung/);
    }
    assert.equal(decide({ ...fields, postalCode: "10115" }).authority, null);
    assert.equal(decide({ ...fields, district: "Landkreis Bamberg" }).authority, null);
    assert.equal(decide({ ...fields, postalCode: "" }).authority, null);
  });
}

for (const [municipality, postalCode, placeType, category, expected] of [
  ["Fürth", "90762", "park", "Sperrmüll", /Mängelmelder/],
  ["Fürth", "90762", "forest", "Elektroschrott", /Abfallrecht/],
  ["Fürth", "90762", "park", "Gefahrstoffe", /Abfallrecht/],
  ["Erlangen", "91058", "private", "Bauschutt", /Stadt Erlangen/],
  ["Schwabach", "91126", "public", "Hausmüll", /Mängelmelder/],
  ["Schwabach", "91126", "forest", "Gefahrstoffe", /Umweltschutzamt/],
  ["Zirndorf", "90513", "park", "Sperrmüll", /Stadt Zirndorf/],
  ["Zirndorf", "90513", "park", "Bauschutt", /Landratsamt Fürth/],
  ["Lauf an der Pegnitz", "91207", "public", "Plastik", /Stadt Lauf/],
  ["Lauf an der Pegnitz", "91207", "public", "Gefahrstoffe", /Landratsamt Nürnberger Land/],
]) {
  test([municipality, placeType, category].join(" · "), () => {
    const result = decide({ municipality, postalCode, placeType, category });
    assert.match(result.authority.name, expected);
    if (category === "Gefahrstoffe") assert.match(result.advisory, /112/);
  });
}

test("Gemeindename, PLZ, Adresse und Kreis werden gemeinsam abgeglichen", () => {
  const erlangen = { municipality: "Erlangen", postalCode: "91054" };
  assert.match(decide(erlangen).authority.name, /Stadt Erlangen/);
  assert.match(decide({ municipality: "Buckenhof", postalCode: "91054" }).authority.name, /Landratsamt Erlangen-Höchstadt/);
  for (const fields of [
    { ...erlangen, district: "Erlangen-Höchstadt" },
    { ...erlangen, address: "Beispielweg, 91054 Buckenhof" },
    { municipality: "Fürth", postalCode: "90762", district: "Landkreis Fürth" },
    { municipality: "Fürth", postalCode: "" },
    { municipality: "Fürth", postalCode: "64658" },
    { municipality: "Zirndorf", postalCode: "90505" },
    { municipality: "Gremsdorf", postalCode: "91315" },
    { municipality: "Nürnberger Land", postalCode: "91207" },
    { municipality: "Bamberg", postalCode: "96047" },
  ]) assert.equal(decide(fields).authority, null, JSON.stringify(fields));
  assert.match(decide({ municipality: "Fuerth", postalCode: "", district: "Stadt Fuerth" }).authority.name, /Stadt Fürth/);
  assert.match(decide({ municipality: "Markt Rosstal", postalCode: "90574", district: "Landkreis Fuerth" }).authority.name, /Landratsamt Fürth/);
});

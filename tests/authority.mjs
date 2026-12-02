import assert from "node:assert/strict";
import { test } from "node:test";
import { addressLocality, suggestAuthority } from "../authority.mjs";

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

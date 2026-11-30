# P1-Freigabecheckliste

Stand 30. November 2026. Die lokale Abnahme mit getrennten Buckets ist dokumentiert. Die Produktionsfreigabe bleibt offen.

## 1. Historisches Foto und Datenbestand

- [x] **Objekt gefunden.** Die gemeldete lesende Prüfung 007 ergab für Bild 1 und Meldung 1 genau einen exakten Objekttreffer, keinen weiteren erkannten Verweis sowie Abweichungen beim Eigentümer- und Meldungsordner. Das ist ein Nachweis für die Übereinstimmung des gespeicherten Schlüssels mit den Storage-Metadaten.
- [x] **GitHub-Historie geprüft.** Die älteste sichtbare Fassung vom 24. November 2026 erzeugt den Schlüssel als `user.id + "/" + pending.id + "/" + crypto.randomUUID() + "." + ext`. Sie lädt nach `report-images` hoch und speichert den relativen Schlüssel in `report_images.image_url`. Die späteren Fassungen behalten das Muster bei. Version 0.10 erzeugt kurzlebige signierte Lese-URLs bei der Anzeige. [Ältester Uploadcode](https://github.com/Hermanson-Watch/trashwatch/blob/efb5677/index.html#L186-L207) · [Upload in Version 0.7](https://github.com/Hermanson-Watch/trashwatch/blob/7e886ce/index.html#L41-L44) · [Anzeige in Version 0.10](https://github.com/Hermanson-Watch/trashwatch/blob/a225bc4/index.html#L83-L85)
- [ ] **Herkunft und Eigentümerschaft getrennt bestätigen.** Der gemeldete Bildeintrag vom 12. August 2026 ist älter als die sichtbare GitHub-Historie. Der gespeicherte signierte URL-Wert und die Ordnerabweichungen lassen sich aus dem versionierten Schreibpfad nicht erklären. Ein Import oder ein älterer Client bleibt eine unbestätigte Möglichkeit.
- [ ] **Bei Bedarf intern lesend nach Belegen suchen.** Eine berechtigte Person prüft die Objektidentität, verfügbare Eigentümermetadaten und vorhandene Upload-, Audit- oder Importnachweise gegen die zum Uploadzeitpunkt belegte Gast-ID und Meldungszuordnung. Eine Übereinstimmung ohne unabhängigen Nachweis der Beziehung zwischen Upload und Meldung reicht nicht aus. Ein Dienstkonto als Uploader, übereinstimmende Zeiten, ein ähnlicher Dateiname oder der vorhandene Fremdschlüssel reichen jeweils ebenfalls nicht aus. Nach außen nur Prüfergebnis und Quellenart teilen. Schlüsselpfade, URLs, Tokens und Gast-IDs bleiben im berechtigten Prüfbereich.
- [ ] **Umgang mit dem Altbestand freigeben.** Bis zur Klärung bleiben Objekt, Bildzeile, ursprünglicher Verweis und Meldung unverändert im privaten Altbestand. Die Anwendung wertet den historischen Link nicht als Autorisierung und stellt dafür keinen neuen Lese-Link aus. Das dokumentierte Objekt wird weder automatisch umgehängt, kopiert noch gelöscht. Bei fehlendem Nachweis bleibt es dauerhaft ein ungeklärter Altfall. Die bestehende P1-Sperre auch für andere Löschvorgänge bleibt aktiv, weil ein unklarer Verweis auf ein von der Löschung betroffenes Objekt zeigen kann. Vor einer Freigabe mit aktiver Löschfunktion braucht es eine separat geprüfte Lösung für diesen Fall.

## 2. Produktives Geocoding

- [ ] Die eingesetzte Fassung von `reverse-geocode` und die SQL-Definition des Limiters anhand der [Geocoding-Prüfanleitung](REVERSE_GEOCODE_REVIEW.md) prüfen. Der lokale Ersatz belegt nur das Verhalten des Testprofils.
- [ ] Sitzungsprüfung, Limiter und Fehlerpfade mit synthetischen Daten nachweisen. Die Koordinatenübermittlung und Protokollierung datensparsam bestätigen.

## 3. Storage-Wechsel und Betriebsbereitschaft

- [x] Lokale P0- und P1-Zwei-Gast-Suiten, EXIF-Test und Wechseltest gegen Storage `v1.33.5` bestanden. Acht Anlege- und Überschreibversuche mit Altlinks wurden auf beiden Buckets zusammen abgewiesen.
- [ ] Den lesenden [Preflight](000_read_only_preflight.sql) anhand des vorgesehenen Migrationsstands bestätigen. Prüfen, dass der private Zielbucket im Zielprojekt neu und bisher unbenutzt ist. Dienstrollen und direkte Schreib- oder Signaturpfade inventarisieren.
- [ ] Den Altlink-Wechsel mit der tatsächlich vorgesehenen Storage-Version in einer isolierten Umgebung wiederholen. Privates Lesen bestehender Bilder, abgewiesene Altlink-Uploads, EXIF-Entfernung für neue Bilder und den Altbucket-Schreibstopp nachweisen.
- [ ] Die [Rollback-Schritte](README.md#geplanter-rollback) und den Wiederanlauf unterbrochener Löschvorgänge mit synthetischen Daten prüfen. Beim Rollback beide Buckets privat und lesbar halten. Der Altbestand bleibt erhalten.
- [ ] Auf iOS und Android den Meldeablauf mit Kamera, Galerie, abgelehnter Standortfreigabe und schwacher Verbindung prüfen. Aufbewahrungsfristen, Zugriffs- und Löschanfragen bei verlorener Gastsitzung sowie Speicherkontingente klären.
- [ ] Freigabeentscheidung mit geprüftem Commit, Storage-Version, Geocoding-Revision und den Ergebnissen der offenen Punkte festhalten. Ein produktiver Wechsel erfordert einen eigenen Auftrag.

**Fortschritt zur Geocoding-Prüfung.** Dashboard und sichtbarer Produktionscode wurden manuell geprüft. Die lokale Laufzeitprüfung mit Anbieterersatz ist ergänzt. Für die Produktionsabnahme bleiben die genaue Revision, der vollständige Code einschließlich der Koordinatengrenzen und eine isolierte Prüfung dieser Revision offen. [Befunde und Nachweise](REVERSE_GEOCODE_REVIEW.md)

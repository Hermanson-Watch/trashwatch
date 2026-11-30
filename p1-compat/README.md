# P1 · Produktionskompatibilität und Sicherheit

Diese Änderung verwendet die manuell beschriebene Produktionsstruktur als Vertrag. Die Kandidatenmigration wurde für ein synthetisches Abbild entwickelt. Weder das Schema noch Nutzerdaten aus dem Live-System wurden abgerufen. Der Browser und die gemeinsamen Edge Functions bleiben auf lokale Endpunkte begrenzt.

**TrashWatch verfolgt Müll – keine Menschen.**

## Abgleich

| Bereich | Behandlung in P1 |
|---|---|
| Meldungen | Die bestehende Identity-Spalte, der Trigger `assign_report_number`, vorhandene Nummern und Gast-IDs bleiben erhalten. `enviroment` wird weiterhin so geschrieben. Ein neuer Trigger validiert neue Gastmeldungen, begrenzt ihre Anzahl und ergänzt die Nürnberger Routing-Angabe, wenn sie fehlt. Historische NULL-Werte bleiben bestehen. |
| Fotos | `report_images.id` bleibt der Primärschlüssel. Historische Mehrfachfotos und AI-Spalten bleiben erhalten. Neue Fotos werden serverseitig verarbeitet. Der feste Name `photo.jpg` für neu verarbeitete Fotos ermöglicht sichere Wiederholungsversuche. Die Migration bricht bei einer Kollision dieses Pfads ab. Der zusätzliche Index auf `report_id` hilft bei Lese- und Löschvorgängen. |
| Rechte | Restriktive Policies ergänzen die vorhandenen Regeln. Gastkonten dürfen Fotoobjekte und Zuordnungen nur lesen, wenn sie zur eigenen aktiven Meldung gehören. Direkte Gast-Schreibzugriffe auf Fotos im Bucket oder in `report_images` werden unterbunden. Der Bucket bleibt privat. Andere Buckets behalten ihre bisherigen Policies. |
| Bildschutz | Die App verkleinert und kodiert das Bild lokal als JPEG. Der Server prüft Dateigröße, decodiert die Bilddaten und speichert eine erneute JPEG-Kodierung ohne ursprüngliche EXIF-Daten. Die Obergrenzen bleiben 1,5 MiB und 1.600 Pixel Kantenlänge. Bestehende Binärdateien werden dabei nicht neu verarbeitet. |
| Löschung | Eine geprüfte Meldung wird zur Löschung vorgemerkt. Die Storage-API entfernt vorhandene Objekte in ihrem Ordner in begrenzten Stapeln, auch Uploads ohne Zuordnung. Dann löscht eine Datenbanktransaktion die Fotozeilen und die Meldung ohne `ON DELETE CASCADE`. Der Storage-Trigger verhindert parallele neue Objekte für eine vorgemerkte Meldung. Bei unklaren oder geteilten historischen Zuordnungen stoppt der Vorgang vor der Objektlöschung. |
| Standortlimit | Der bestehende Vertrag mit 10 Abfragen pro Gast und UTC-Stunde sowie 500 global pro UTC-Tag bleibt unverändert. Die Migration lässt den Funktionskörper und die Zähler bestehen, beschränkt den direkten Aufruf auf den Server und prüft verbliebene Rechte von `anon` und `authenticated`. Der lokale Ersatz ruft diesen Vertrag mit der ID der verifizierten Sitzung auf. |
| Weitere Regeln | `rls_auto_enable` bleibt unangetastet. Neue Meldungen erhalten lokale Pilotgrenzen von 5 pro Gast und 200 global je UTC-Tag. Uploadversuche erhalten 10 pro Gast und 300 global je UTC-Tag. Diese Werte sind vor einer Freigabe fachlich zu bestätigen. |

## Lokale Prüfung

- `node --test tests/browser.mjs tests/sql.mjs tests/photo.mjs tests/p1-sql.mjs` prüft Browser, P0-SQL, Bildverarbeitung und P1-SQL einschließlich synthetischer Altbestände.
- `deno test --no-lock tests/edge_test.ts` prüft den gemeinsamen Edge-HTTP-Code.
- Für den realen P1-Stack aus dem Repository-Stamm `bash p1-local/prepare.sh` ausführen. Das kopiert die Kandidatenmigration und die gemeinsame Medienfunktion in das lokale Testprofil. Danach in `p1-local` den lokalen Stack mit `supabase start` starten. P0 und P1 verwenden dieselben Loopback-Ports und laufen daher nacheinander.
- Aus dem Repository-Stamm `TRASHWATCH_TEST_PROFILE=p1 node --test tests/supabase.mjs` für P1 und `node --test tests/supabase.mjs` für P0 verwenden. Beide Profile testen mit Wegwerfkonten. Die P1-Adressfunktion liefert eine feste Testadresse. Sie ist kein Ersatz für die Produktionsfunktion.

## Voraussetzungen für eine spätere Freigabe

1. Die Abfragen in [000_read_only_preflight.sql](000_read_only_preflight.sql) mit Zustimmung der zuständigen Person im Produktionsprojekt prüfen. Sie liefern aggregierte Pfadbefunde, den Bucket-Zustand, Fremdschlüssel und Funktionsrechte. Bei abweichenden Pfaden, gemeinsam genutzten Objekten, potenziell verwaisten Objekten außerhalb des Meldungsordners, Pfadkollisionen, IDs außerhalb des sicheren Browser-Ganzzahlbereichs oder weiteren Fremdschlüsseln zuerst einen sicheren Umgang mit den betroffenen Altdaten festlegen.
2. Die tatsächliche Definition, Rückgabe und Konkurrenzsicherheit von `consume_geocode_limit` sowie den Aufruf in der produktiven Edge Function prüfen. Der Test bildet nur die beschriebenen Grenzwerte nach. Die Edge Function muss vor jeder Anbieterabfrage die Sitzung verifizieren und den Limiter mit ihrer Serverrolle aufrufen. SQL allein kann weder diesen Ablauf noch andere Aufrufpfade zum Anbieter belegen.
3. Die produktive Auth-Konfiguration, Dienstrollen, bestehende signierte Upload-URLs, Upload-Clients und Verwaltungstätigkeiten im Foto-Bucket prüfen. Vor dem Umschalten müssen alte Upload-URLs abgelaufen und unvereinbare Altclients oder Direkt-Uploads stillgelegt sein. Der bisherige Uploadweg soll nach dem Umschalten an der neuen Sicherheitsgrenze scheitern. Bereits ausgestellte signierte Lese-URLs bleiben bis zum Ablauf gültig, sofern das Objekt noch existiert.
4. Die FK-Behandlung und den Storage-Trigger mit der tatsächlich eingesetzten Storage-Version abnehmen. Die Pipeline verwaltet Binärdateien über die Storage-API. Fotos mit unbekanntem Speicherort, spätere Objektreplikate und Backup-Laufzeiten brauchen eigene Verfahren. Bestehende Bilder können weiterhin ursprüngliche Metadaten enthalten.
5. Wartungsprozess, Löschfristen, Umgang mit verlorenen Gastsitzungen, einen getesteten Restore und den Produktivendpunkt der App freigeben. Die lokale Fassung wird durch diese Migration allein nicht zu einer veröffentlichten App.

## Geplanter Rollback

- **Vor dem Umschalten** die exakten Bucket-Werte und die wirksamen Funktionsrechte samt Grant-Option sichern. Eine genehmigte Testkopie verwenden. Den Index bei einer großen Tabelle in einem separaten, vorher geprüften Schritt mit `CREATE INDEX CONCURRENTLY` anlegen. Die Kandidatenmigration arbeitet atomar und bricht bei Sperrkonflikten nach kurzer Wartezeit ab.
- **Bei Fehlern nach dem Umschalten** Upload und Löschstart vorübergehend deaktivieren und vorgemerkte Löschungen mit einem geprüften Wartungslauf abschließen. Die Löschsperre erst zurücknehmen, wenn keine Einträge mehr vorgemerkt sind. Gelöschte Meldungen werden durch einen technischen Rollback nicht wiederhergestellt.
- **Für die Rückkehr zum alten Backendvertrag** in einer geprüften Transaktion die ergänzenden `trashwatch_p1_*`-Policies und -Trigger sowie `p0_report_object_guard` abnehmen. Die vorab erfassten Bucket-Werte und die exakten Geo-Funktionsrechte wiederherstellen. Neue Medien-RPCs für die Dienstrolle sperren und den passenden App-Stand aktivieren. Neue Spalten, Zähler und Indizes können zunächst bleiben. Der alte direkte Uploadweg würde damit wieder möglich und braucht eine gesonderte Sicherheitsfreigabe. Bis dahin bleibt er gesperrt.

## Ergebnis der lokalen Abnahme

Bestanden sind fünf Browser-, SQL- und Bildtests, zwei Deno-Tests sowie der vollständige Zwei-Gast-Test auf beiden lokalen Supabase-Profilen. Die Edge Functions haben zusätzlich die Deno-Typprüfung bestanden. In der Cloud wurden die Edge-Abhängigkeiten wie bei der P0-Abnahme lokal gebündelt. Die Tests nutzten synthetische Bilddateien und Gastkonten. Die nachträglich ergänzte Vorbedingung für weitere Fremdschlüssel wurde im SQL-Test auch auf Abbruch der Migration geprüft.

Ausstehend bleiben der produktive Konfigurationsabgleich, die Prüfung des echten Geo-Aufrufpfads, die Freigabe für den Umgang mit alten Objekten und der Test auf echten Mobilgeräten.

# TrashWatch 0.10 · Entwicklungsstand P0

Stand 30. November 2026. Der Implementierungscommit `72183cb` liegt auf `trashwatch-p0-security`. Dieser Branch dient der lokalen Sicherheitsabnahme mit synthetischen Daten. Das Logo, die Gestaltung und die deutsche Oberfläche stammen aus TrashWatch 0.10.

## Was sich geändert hat

- **Meldungen und Fotos sind privat.** Die lokalen Datenbankregeln beschränken den Zugriff auf die eigene Gastkennung. Fotos liegen in einem privaten Bucket. Die App fordert für die Anzeige kurzlebige Links an.
- **Meldungen und Fotos lassen sich gemeinsam löschen.** Die Anwendung merkt begonnene Löschungen vor und blendet die Meldung aus. Die Bereinigung lässt sich nach einer Unterbrechung fortsetzen.
- **Fotos und Standortdaten werden begrenzt.** Fotos werden verkleinert und ohne ursprüngliche EXIF-Metadaten neu kodiert. Die Ortung läuft einmalig auf Klick. Eine manuelle Fundortkorrektur entfernt zuvor erfasste GPS-Koordinaten.
- **Der lokale Server prüft Eingaben und begrenzt Anfragen.** Meldungen, Foto-Uploads und Adressabfragen haben Tagesgrenzen. Die Adresssuche liefert im Test eine feste Nürnberger Testadresse.

**TrashWatch verfolgt Müll – keine Menschen.**

## Lokale Prüfungen außerhalb des vollständigen Supabase-Stacks

| Prüfung | Stand |
|---|---|
| Browserregression | Bestanden. Meldeformular, Standortkorrektur, Routing, Foto, Löschdialog und mobile Ansicht mit synthetischem Backend. |
| PostgreSQL-WASM | Bestanden. Zwei getrennte Gastrollen, eigene Meldungen, Fotozugriff, Löschsperre und Meldungslimits auf einem vereinfachten Schema. |
| JPEG- und Edge-Tests | Bestanden. EXIF-Entfernung, ungültige Bilddaten, Anfragegrößen und Browser-Ursprünge. |

Diese sechs Tests wurden nach der Sicherung des Implementierungscommits erneut ausgeführt. Die Startbefehle und den vollständigen Integrationslauf beschreibt die [lokale Anleitung](README.md).

## Docker und vollständiger Supabase-Stack

Der verwaltete Docker-Dienst verwendet VFS. Der reguläre Import des PostgreSQL-Images mit 52 Schichten brach wegen Platzmangels ab. In dieser Cloud-Instanz ließ sich das ohne Dienst- oder Tarifwechsel beheben. Das Dateisystem des offiziellen Images `supabase/postgres:17.6.1.072` wurde lokal aus Docker Hub exportiert und mit der ursprünglichen Laufzeitkonfiguration als Ein-Schicht-Image geladen. PostgreSQL startete anschließend und beide Testmigrationen wurden angewendet. Der Docker-Dienst und vorhandene Volumes wurden dabei nicht umkonfiguriert.

Der Standard-Runner der Supabase CLI brauchte externe Module, die der Cloud-Container nicht erreichen konnte. Für die Abnahme wurden der Runner und die Edge Functions lokal gebündelt und ausschließlich für die Dauer dieses Testbetriebs eingesetzt. Anfragen an das interne Supabase-Gateway blieben im lokalen Docker-Netz. Die erzeugten Dateien und lokalen Zugangsdaten gehören nicht zum Git-Branch.

**Der vollständige Zwei-Gast-Sicherheitstest ist bestanden.** Er lief gegen lokales GoTrue, PostgreSQL/PostgREST, Storage und den Edge Runtime mit zwei synthetischen Gastkonten. Geprüft wurden die Trennung der Konten, erlaubte und abgewiesene Fotozugriffe, private Links, Validierung, EXIF-Entfernung, vollständige und wiederholte Löschung, Wiederaufnahme nach Unterbrechung, gleichzeitiger Upload und Löschung sowie Tagesgrenzen.

Beim ersten Lauf fiel ein Fehler im lokalen Wartungszugriff auf. Die CLI kann denselben Dienstzugang mit unterschiedlichen gültigen Signaturen ausstellen. Der Wartungszugriff prüft jetzt in diesem Fall die Signatur und die Dienstrolle über Supabase Auth. Ein Gastkonto bleibt ausgeschlossen.

## Vor einer Übernahme in den Produktivbetrieb

1. Das tatsächliche Supabase-Schema, die wirksamen Datenbank- und Storage-Regeln und die vorhandene Adressfunktion mit den lokalen Annahmen abgleichen. Dazu genügen geschwärzte Definitionen und Einstellungen.
2. Löschfristen und den Löschweg bei verlorener Gastsitzung festlegen. Backups, Protokolle und alte oder verwaiste Uploads einbeziehen.
3. Den Meldeablauf auf echten iOS- und Android-Geräten prüfen. Dazu gehören die Kamera, verweigerte Ortung und Verbindungsabbrüche.

Die Migrationen in diesem Branch sind für einen leeren lokalen Teststack gedacht. Die App und das produktive Supabase-System wurden für diese Arbeiten weder veröffentlicht noch umgestellt.

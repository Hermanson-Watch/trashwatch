# P0 – Zugriffsschutz und Datenflüsse

Der Stack in diesem Verzeichnis ist für eine lokale, leere Testdatenbank mit synthetischen Daten vorgesehen. Die Basismigration bildet nur die Schnittstelle aus `index.html` ab. ID-Typ, Fremdschlüssel, Statuswerte, Zuordnungen und Bucket-Konfiguration sind Entscheidungen für die Testumgebung. Die zweite Migration richtet Zugriffsregeln, Fotozuordnungen, Löschsperre und Kontingente für dieses Schema ein. Beide Migrationen sind für die leere Testdatenbank gedacht. Vor einer Übernahme auf eine bestehende Datenbank sind die unten aufgeführten Abgleiche erforderlich.

## Lokal starten und prüfen

Voraussetzungen sind Docker, die Supabase CLI (getesteter CLI-Stand 2.72.8), Node.js 22 oder neuer, Python 3 und Chromium für den Browser-Regressionslauf. Die Container und npm-Abhängigkeiten können beim ersten Start heruntergeladen werden.

```sh
cd p0-local
supabase start
npm ci
bash configure-browser.sh
cd ..
python3 -m http.server 8000 --bind 127.0.0.1
```

Öffne im Browser den lokalen Webserver auf Port 8000. Auf `localhost` und `127.0.0.1` verwendet die Seite ausschließlich die lokale Supabase-API auf Port 54321 und das lokal gebündelte SDK. Bei fehlender Konfiguration bleibt der lokale Meldebutton gesperrt. Die Vorbereitung schreibt nur den öffentlichen lokalen Schlüssel in die Browserkonfiguration. Die lokale Adresssuche liefert eine feste synthetische Nürnberger Adresse. Zugriffe auf Geoapify und Service-Anmeldedaten sind für diese Tests nicht erforderlich.

In einer Umgebung, in der der Zugriff auf die AWS-Registry fehlt, unterstützt die CLI den offiziellen Image-Namensraum auf Docker Hub über `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io supabase start`.

Aus dem Repository-Stamm:

```sh
node --test tests/browser.mjs tests/sql.mjs tests/photo.mjs
deno test --no-lock tests/edge_test.ts
node --test tests/supabase.mjs
```

Der zusätzliche Deno-Lauf prüft Anfragegrößen und Browser-Ursprünge direkt in den Edge-Hilfsfunktionen. Der Fototest prüft die echte serverseitige JPEG-Neukodierung und die Ablehnung ungültiger Bilddaten. Der SQL-Test verwendet PostgreSQL-WASM und prüft Rechte, Eigentümerschaft, Löschsperre und Meldungslimit mit vereinfachten Supabase-Tabellen. Er benötigt keinen Docker-Stack. Der Browserlauf startet seine eigenen simulierten Supabase-Antworten. Er prüft die deutschsprachige Oberfläche, GPS und manuelle Validierung, Routing, Sitzung, Meldung, JPEG-Aufbereitung, Fotovergrößerung und Löschablauf bei 320 Pixeln. `CHROMIUM` kann bei Bedarf auf das lokale Browserprogramm zeigen. Der Supabase-Lauf braucht den lokalen Stack mit Edge Functions. Er erzeugt zwei neue anonyme Wegwerfkonten und testet die realen API-Rechte und Speicheroperationen. Der Test verwendet intern die lokale CLI-Konfiguration. Schlüssel werden weder ausgegeben noch ins Repository geschrieben.

Den lokalen Wartungslauf für ausstehende Löschungen und veraltete Kontingentzähler startest du aus dem Repository-Stamm mit `node p0-local/sweep.mjs`. Er bearbeitet bis zu zehn Löschungen pro Aufruf. Die App versucht ausstehende eigene Löschungen beim Öffnen der Meldungsliste ebenfalls erneut. Eine Zeitplanung für den Wartungslauf gehört zur späteren Betriebsumgebung.

## Verhalten in der Testumgebung

| Bereich | Verhalten |
|---|---|
| Meldungen | Authentifizierte Gäste lesen und erzeugen nur eigene Meldungen. Die Datenbank setzt Meldungsnummer und Anfangsstatus, berechnet die Nürnberger Meldestelle und validiert Eingaben. |
| Bilder | Der private Bucket erlaubt Gastkonten den Abruf ausschließlich über eigene aktive Fotozuordnungen. Eine geprüfte Gastsitzung lädt über die lokale Edge Function hoch. Der Browser kodiert das Bild als JPEG neu. Der Server prüft Größe und Bildinhalt und kodiert es erneut, damit Originalmetadaten nicht gespeichert werden. |
| Löschung | Die Meldung wird zuerst vorgemerkt. Die App blendet sie sofort aus. Der Storage-Trigger synchronisiert Objektzuordnungen mit dem Löschstatus. Der Server entfernt das Foto über die Storage-API und löscht den Datensatz samt Zuordnung nach erfolgreicher Bereinigung. Ein Upload ohne fertige Zuordnung liegt am selben festen Pfad und wird beim Löschen mit erfasst. |
| Standort | GPS-Abfrage auf Klick. Manuelles Bearbeiten der Fundortadresse verwirft zuvor erfasste GPS-Koordinaten. Die externe Karte wird weiterhin erst bei aktivem Klick geöffnet. |
| Grenzen | Pro UTC-Tag 5 Meldungen, 10 Uploadversuche und 10 Adressabfragen je Gast. Für die jeweilige Summe aller Gäste gelten 200, 300 und 300. Uploads sind auf 1,5 MiB und 1.600 Pixel Kantenlänge begrenzt. Die lokale Auth-Konfiguration setzt zusätzlich das Supabase-Limit für anonyme Anmeldungen auf 30. Limits sind Testwerte. |

Diese Branch-Fassung verbindet sich ausschließlich über Loopback. Der bisherige gehostete Supabase-Endpunkt ist in diesem Branch aus der HTML-Seite entfernt, damit ein versehentlicher Aufruf der Entwicklungsfassung keine Produktionsdaten berührt.

## Vor einer späteren Übernahme klären

- Geschwärzte Definitionen von `reports` und `report_images`, Tabellenrechte, RLS-Regeln, Funktionen und Trigger. Bestehende ID-Typen, Fotoanzahl und vorhandene Objektpfade anhand des tatsächlichen Schemas prüfen.
- Bucket-Einstellungen und Storage-Policies prüfen. Den Storage-Trigger und seine Konkurrenzfälle mit der tatsächlichen Storage-Version abnehmen. Bestehende Fotos brauchen ein eigenes Bereinigungs- und Migrationskonzept.
- Rückgabeverhalten, Autorisierung, Zeitlimits und Logs der vorhandenen `reverse-geocode`-Funktion prüfen. Die lokale Funktion ersetzt sie nur für Tests. Externe Koordinatenweitergabe bleibt optional.
- Wartung, Fehlerüberwachung und Aufbewahrung einschließlich Logs, Backups, alter Gastkonten und verwaister Uploads für aktive Meldungen festlegen. Einen Löschweg bei verlorener Gastsitzung definieren. Festlegen, ob beim Pilot Datenbank- und Storage-Zugriffe mit weiteren operativen Rollen koexistieren müssen.
- Schwellen für unterschiedliche Pilotlast und Kontingente bestätigen. Das globale Limit schützt das Arbeitsbudget. Bei Missbrauch kann es vorübergehend legitime Meldungen blockieren. Dazu gehört ein verständlicher Betriebsprozess.
- Fotos können trotz Metadatenentfernung Personen, Kennzeichen oder private Orte zeigen. Der Hinweis in der Oberfläche bleibt nötig. Für den Pilot die Freigabe an Browser- und Gerätetests sowie die Datenschutz- und Betreiberinformationen knüpfen.

## Stand der lokalen Abnahme

- Bestanden: Chromium-Regression mit simulierten Supabase-Antworten, PostgreSQL-WASM mit zwei Gastrollen, tatsächliche serverseitige JPEG-Neukodierung und Deno-Tests für CORS und Anfragegröße.
- Bestanden: Deno-Typprüfung beider Edge Functions, Browser-SDK-Build und npm-Abhängigkeitsprüfung.
- Offen: `tests/supabase.mjs` gegen den vollständigen Stack. Der Docker-Dienst meldete beim Registrieren des PostgreSQL-Images aus Docker Hub `no space left on device`. Damit fehlen die integrierten Nachweise für Gastanmeldung, signierte Foto-Links sowie den Upload-Lösch-Konkurrenzfall über die echte Storage-API.

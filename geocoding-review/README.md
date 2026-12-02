# TrashWatch · Korrektur für reverse-geocode

Die korrigierte Fassung in `reverse-geocode/index.ts` basiert auf der aktiven Supabase-Revision 1 mit dem Bundle-Hash `a2444aa1ad0795c789b4ed413f2f3077e6033bf651016ac0ab401fe26cf07948`. Das lokale P1-Testprofil und die P2-Oberfläche verwenden weiterhin ihre bisherigen Dateien. Die Fassung in diesem Verzeichnis ist für die spätere Übernahme vorbereitet.

Nach erfolgreicher Sitzungsprüfung erhalten fehlerhaftes JSON, `null`, Arrays und JSON-Skalare den Status `400`. Diese Anfragen erreichen weder den Limiter noch Geoapify. Die bestehende Zeitgrenze von zehn Sekunden gilt beim Abrufen und Einlesen der Geoapify-Antwort. Ein Ablauf dieser Frist ergibt `504`. Ein gewöhnlicher Netzwerkfehler führt weiterhin zu `500`.

## Isolierte Prüfung

Ausgeführt mit Node.js 24 und PGlite 0.3.14. Die Funktionstests führen den Handler mit Ersatzdiensten aus. Der SQL-Test verwendet eine flüchtige PostgreSQL-Datenbank mit dem lesend übernommenen Funktionsstand, nachgebildeter Tabelle und nachgebildeten Rollenrechten. Alle Koordinaten, Kennungen und Schlüssel sind synthetisch. Die Tests rufen weder Geoapify noch produktive Endpunkte auf. In Supabase wurden ausschließlich Definitionen und Schemametadaten gelesen.

| Prüfung | Ergebnis |
| --- | --- |
| Alle 17 bisherigen Funktionstests | Bestanden mit den erwarteten Statuscodes, einschließlich `400` und `504` |
| Vier zusätzliche Funktionstests | Bestanden für Array, Skalar, Timeout beim Lesen der Antwort und gewöhnlichen Netzwerkfehler |
| Stundenlimit | Anfragen 1 bis 10 erlaubt, Anfrage 11 abgewiesen. Der Tageszähler steigt bei dieser Ablehnung nicht weiter. |
| Tageslimit | Übergang von 499 auf 500 erlaubt. Der nächste Aufruf wird abgewiesen und erhöht nur den Nutzerzähler. |
| Zähler und Rollen | Getrennte Nutzerzähler und gemeinsame UTC-Tagesgrenze bestätigt. Null-ID erzeugt keinen Eintrag. Im Testprofil ist der Aufruf als `anon` und `authenticated` gesperrt. Rollback entfernt alle Testdaten. |

Reproduktion aus dem Repository-Verzeichnis:

```sh
node --test geocoding-review/function.test.cjs
test_deps=$(mktemp -d)
npm install --prefix "$test_deps" --no-audit --no-fund @electric-sql/pglite@0.3.14
NODE_PATH="$test_deps/node_modules" node --test geocoding-review/limiter.test.cjs
```

## Verbleibende Risiken

- Supabase Edge Runtime, echte Auth-Sitzungen und die tatsächliche Kommunikation mit Geoapify wurden in diesem Durchlauf nicht getestet.
- PGlite bestätigt die sequenzielle SQL-Zählung. Gleichzeitige Aufrufe über mehrere Datenbankverbindungen, UTC-Fensterwechsel und die vollständige produktive Rollenkonfiguration wurden nicht nachgestellt.
- Ein Geoapify-Timeout verbraucht einen Platz im Limit, da die Zählung vor dem Anbieteraufruf erfolgt. Auch bei erreichtem globalen Tageslimit kann ein Aufruf noch den Nutzerzähler erhöhen. Der SQL-Limiter wurde unverändert übernommen.
- Die produktive Übermittlung von Koordinaten und die Protokollierung bei Geoapify waren nicht Teil der Prüfung.

Die Korrektur liegt lokal. Es gab kein Deployment, keine Produktionsschreibzugriffe und keine Änderung an `main`.

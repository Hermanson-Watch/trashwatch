# TrashWatch · Korrektur für reverse-geocode

Die korrigierte Fassung in `reverse-geocode/index.ts` basiert auf der aktiven Supabase-Revision 1 mit dem Bundle-Hash `a2444aa1ad0795c789b4ed413f2f3077e6033bf651016ac0ab401fe26cf07948`. Das lokale P1-Testprofil und die P2-Oberfläche verwenden weiterhin ihre bisherigen Dateien. Die Fassung in diesem Verzeichnis ist für die spätere Übernahme vorbereitet.

Nach erfolgreicher Sitzungsprüfung erhalten fehlerhaftes JSON, `null`, Arrays und JSON-Skalare den Status `400`. Diese Anfragen erreichen weder den Limiter noch Geoapify. Die bestehende Zeitgrenze von zehn Sekunden gilt beim Abrufen und Einlesen der Geoapify-Antwort. Ein Ablauf dieser Frist ergibt `504`. Ein gewöhnlicher Netzwerkfehler führt weiterhin zu `500`.

## Ursprüngliche isolierte Prüfung (bb1390a)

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

## PostgreSQL 17 · Parallelität und UTC-Wechsel

Die vorbereitete SQL-Korrektur steht in `limiter.update.sql`. Sie behält Signatur, Limits und Berechtigungen der vorhandenen Funktion bei. Erreicht der Tageszähler sein Limit, rollt ein PL/pgSQL-Unterblock die zuvor erfolgte Änderung am Nutzerzähler zurück. Für den Stundenschlüssel verwendet die Korrektur `HH24`. Das alte Format `HH` legte beispielsweise 11 und 23 Uhr desselben UTC-Tags im selben Zähler ab.

Die Tests liefen gegen lokales PostgreSQL 17.12 in einem Docker-Container ohne Netzwerk. Sie prüfen den ursprünglichen und den korrigierten SQL-Stand mit getrennten PostgreSQL-Verbindungen.

| Prüfung | Ergebnis |
| --- | --- |
| 24 parallele Aufrufe derselben Nutzer-ID | Beide Fassungen erlauben genau 10. |
| 24 parallele Aufrufe unterschiedlicher Nutzer-IDs bei Tagesstand 499 | Beide Fassungen erlauben genau einen. Im Original zählen alle 24 Nutzerzähler hoch. In der Korrektur steigt nur der Zähler des zugelassenen Nutzers. |
| Tageslimit ausgeschöpft | Die Korrektur lässt vorhandene Nutzerzähler unverändert und legt keinen neuen an. |
| Stunden- und Tageswechsel | Anfragen eine Mikrosekunde vor und genau am jeweiligen UTC-Wechsel bestätigen die neuen Zählerfenster auch mit einer von UTC abweichenden Sitzungszeitzone. |
| 11 und 23 Uhr UTC am selben Tag | Das Original weist den Aufruf um 23 Uhr wegen des bereits vollen 11-Uhr-Zählers ab. Die Korrektur erlaubt ihn. |
| Wiederholung | 21 Handler-Tests, zwei PGlite-Tests und eine PostgreSQL-Suite bestanden. |

Die Grenzfälle ersetzen ausschließlich den Zeitbezug `now()` in einer temporären Kopie der Funktion durch vorgegebene Zeitstempel. Die Paralleltests verwenden die unveränderten SQL-Dateien und die echte Transaktionszeit. Zum Wiederholen in einem frischen, ausschließlich für Tests verwendeten Container:

```sh
docker run --rm -d --name trashwatch-limiter-test --network none \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine
# Nach erfolgreichem PostgreSQL-Start:
TRASHWATCH_TEST_CONTAINER=trashwatch-limiter-test node --test geocoding-review/limiter-postgres.test.cjs
docker stop trashwatch-limiter-test
```

## Verbleibende Risiken

- Supabase Edge Runtime, echte Auth-Sitzungen und die tatsächliche Kommunikation mit Geoapify waren nicht Teil des Tests. Auch die Koordinatenübermittlung und Protokollierung beim Anbieter wurden nicht geprüft.
- Die globale Zählerzeile bleibt ein gemeinsamer Sperrpunkt. Die Tests belegen das Verhalten bei jeweils 24 Verbindungen. Produktionslast, Latenz und Transaktionen über einen echten Fensterwechsel wurden nicht vermessen. Das UTC-Fenster richtet sich nach dem PostgreSQL-Transaktionsbeginn.
- Alte Stundenschlüssel lassen ihre Vormittags- und Nachmittagsanteile im laufenden UTC-Tag nicht trennen. Bei einer späteren Freigabe empfiehlt sich ein koordinierter Wechsel am UTC-Tageswechsel, damit keine alten und neuen Schlüssel am selben Tag zusammentreffen.
- Ein Geoapify-Timeout verbraucht weiterhin einen Platz im Limit, da die Zählung vor dem Anbieteraufruf erfolgt.

Produktionsdatenbank, Deployment, App-Design und `main` wurden nicht geändert.

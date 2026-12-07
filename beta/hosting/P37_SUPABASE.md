# P3.7 · Supabase-Vorbereitung

Lesender Prüfstand vom 7. Dezember 2026 für **TrashWatch-Beta**. Projekt-Ref `pzwdavhjpwhqbzavutyc`, Region `eu-west-1` (Irland), Status `ACTIVE_HEALTHY`. Das bestehende Projekt `bqhaddawiuvgrlvgkgqj` ist ein anderes Ziel.

## Gelesener Stand

- Im Schema `public` gibt es keine Tabellen. Die Zählung ergab null Auth-Nutzer und null Storage-Buckets. Die Funktionsliste ist leer. Die Migrationstabelle ist noch nicht vorhanden.
- Die PostgreSQL-Standardrechte für neue, durch `postgres` erstellte öffentliche Tabellen geben `anon`, `authenticated` und `service_role` standardmäßig keine Datenrechte wie SELECT oder INSERT. Die App-Migrationen enthalten die benötigten expliziten Datenrechte.
- Data API aktiv, automatische Freigabe aus und automatische RLS-Aktivierung an sind Angaben aus dem Dashboard des Projektinhabers. Die SQL-Abfrage liefert keinen unabhängigen Nachweis für die Gateway-Schalter oder die Auth-Konfiguration. Der Build schaltet Hosted-Auth nicht um.

## Vorbereitetes Paket

```sh
npm ci --prefix p0-local
node beta/hosting/prepare.mjs /tmp/trashwatch-p37-beta
node --test beta/security.test.mjs beta/hosting/free-preflight.test.mjs
```

Der lokale Build enthält diese fünf Migrationen in der vorgesehenen Reihenfolge. Die erste Datei enthält das leere Ausgangsschema und keine Beispieldaten.

| Migration | Inhalt |
| --- | --- |
| `20261130000000_disposable_fixture.sql` | Meldungen, Bildverweise, Indizes und explizite RLS-Aktivierung |
| `20261130000001_access_and_media.sql` | Spaltengenaue Rechte, Eigentumsregeln, Budgets, privater Bucket und Schutz bei gleichzeitiger Löschung |
| `20261130000002_media_contract.sql` | Dienstfunktionen für die Löschung |
| `20261130000003_media_bucket.sql` | Einheitliche Zuordnung von Bildreferenzen zum vorgesehenen Bucket |
| `20261202000000_beta.sql` | Testerliste, Sitzungsprüfung und Widerruf, Login- und Geocoding-Limits, Widerruf direkter Storage-Leserechte |

### Explizite Zugriffe

- `authenticated` darf eigene aktive Meldungen und zugehörige Bildverweise gemäß RLS lesen. INSERT in Meldungen ist auf die benötigten Spalten beschränkt. `anon` erhält keine Meldungsrechte. Authentifizierte Konten erhalten weder UPDATE noch DELETE auf den App-Tabellen.
- Der einzige vorgesehene Bucket ist `report-images`. Er bleibt privat und ist auf JPEG bis 1,5 MiB beschränkt. Fotos werden nur nach Eigentums- und Sitzungsprüfung über `report-media` gelesen und vor dem Speichern serverseitig rekodiert. Keine direkte signierte Ausgabe für Tester.
- Die Edge Functions `report-media` und `reverse-geocode` liegen mit ihren Abhängigkeiten im Build. Sie prüfen den Bearer-Token mit Supabase Auth und prüfen anschließend die konkrete Sitzung und die Testfreigabe. Die lokale Gateway-Einstellung `verify_jwt=false` setzt diese Prüfung in der Funktion voraus. Vorsicht beim späteren Übertragen der Einstellung auf das Hosted-Projekt.
- Für den Hosted-Betrieb E-Mail/Passwort aktiv lassen, Selbstregistrierung und anonyme Anmeldung abschalten. Die Site URL und `BETA_APP_ORIGIN` erst mit der tatsächlich gewählten HTTPS-Origin festlegen. Tester administrativ provisionieren und per UUID freigeben. [Provisionierung und Worker-Konfiguration](README.md)
- `GEOAPIFY_API_KEY` gehört nur in das Beta-Edge-Backend. Der bestehende Stunden- und Tageslimiter bildet die angegebenen fünf Anbieteranfragen pro Sekunde nicht exakt ab. Kurzzeitspitzen und Anbieterfehler gehören zur späteren Freigabeprüfung.

## Vor der späteren Anwendung

1. Den oben festgehaltenen Projekt-Ref mit dem Dashboard abgleichen und den weiterhin leeren App-Bestand bestätigen.
2. Die autorisierte HTTPS-Origin und die noch fehlenden Einrichtungsdetails bestätigen. Keine Zugangsdaten über Chat, Git oder Testprotokoll teilen.
3. Migrationen ausschließlich im eindeutig bestätigten Beta-Projekt anwenden. Danach per lesender SQL-Abfrage RLS, Rollenrechte, Migrationen und Bucket prüfen. Mit getrennten Konten auch die effektiven Data-API-Rechte prüfen.
4. Hosted-Auth einstellen, Secrets serverseitig hinterlegen und die beiden Funktionen erst mit der Freigabe bereitstellen. Testkonten, App-Daten, Worker und Geoapify nur für die Beta verwenden.

Dieser Stand umfasst ausschließlich die lesende Prüfung und lokale Vorbereitung.

## Ausführungsprotokoll · 7. Dezember 2026

Nach der Dashboard-Änderung bestätigte der Auth-Endpunkt `disable_signup: true`, E-Mail-Anbieter aktiv und anonyme Anmeldung deaktiviert. Zielname und Ref wurden vor den Schreiboperationen abgeglichen. Der vorherige Versuch wurde abgelehnt. Nach bestätigter Auth-Einstellung wurden die fünf oben genannten Dateien in ihrer Reihenfolge als ein gemeinsamer Eintrag angewendet, damit die endgültigen Berechtigungen zusammen wirksam wurden. Supabase meldet Migration `20261207100327` unter `trashwatch_beta_initial_five_migrations`. Der SQL-Stand war vor der Anwendung leer und es wurden keine Nutzerdaten gelöscht.

- `report-images` ist privat und akzeptiert JPEG bis 1.572.864 Bytes. Beide Edge Functions `report-media` und `reverse-geocode` sind aktiv, jeweils Version 1. Die Funktionen behalten ihre eigene Prüfung von JWT, Sitzung und Beta-Freigabe.
- RLS ist auf allen drei App-Tabellen im öffentlichen Schema aktiv. Rollen- und Policy-Abgleich bestätigten die beschränkten INSERT-Spalten, die Eigentumsprüfung, den fehlenden direkten Storage-Leseweg und die Trennung von Tester- und Service-RPCs. Die interne Tabelle `p0_private.usage` hat keine RLS-Policy und keine Tabellenrechte für Clientrollen.
- Mit einem öffentlichen Projektschlüssel ohne Sitzung antworteten die drei Daten-API-Leseaufrufe mit HTTP 401. Der Versuch, eine synthetische, fehlende Datei über die öffentliche Storage-Route zu lesen, ergab HTTP 400. Beide Edge-Endpunkte lehnten den Aufruf mit HTTP 403 ab. Diese Negativtests bestätigen keinen authentifizierten Upload oder Zugriff mit echten Dateien.
- Security Advisors meldeten vier Hinweise auf Tabellen mit aktivem RLS ohne Policies. Diese Tabellen sind für Clientrollen absichtlich geschlossen. Warnungen betreffen `rls_auto_enable()`, eine Supabase-eigene Funktion mit Rückgabetyp `event_trigger` und EXECUTE-Rechten für die Clientrollen, sowie den für `authenticated` absichtlich verfügbaren `beta_revoke_current_session()`. Die App-Funktion widerruft nur die durch die aktuelle Sitzung bestimmte Sitzung. Die Warnungen wurden dokumentiert. Die Plattformfunktion wurde nicht verändert.
- Offen bleiben der Hosted-End-to-End-Test mit autorisierten Testkonten, Upload, EXIF-Entfernung und vollständiger Löschung. Das Projekt hat aktuell null Auth-Nutzer. Die freigegebene HTTPS-Origin und die Edge-Secrets für den aktiven Testbetrieb wurden in diesem Schritt nicht eingerichtet. Der bereits erfolgreiche isolierte [P3.5.2-End-to-End-Test](https://github.com/Hermanson-Watch/trashwatch/actions/runs/47782764491) bleibt die Referenz und ersetzt die Hosted-Abnahme nicht.

Cloudflare, das bestehende Supabase-Projekt und `main` wurden nicht geändert. Es wurden keine kostenpflichtigen Dienste gebucht.

# TrashWatch P3.3 · Geschützte Smartphone-Beta

Stand 2. Dezember 2026. Dieser Branch bereitet die Beta vor. Der Build erzeugt ausschließlich lokale Dateien in einem neuen Verzeichnis. Ein Cloud-Projekt, Tailnet und echte Geocoding-Schlüssel werden erst bei einer späteren Freigabe eingerichtet.

## Zusammensetzung und Kompatibilität

| Entwicklungsstand | Verwendung in P3.3 |
| --- | --- |
| P0 Sicherheit | Die vier Migrationen des frischen Schemas, Eigentumsprüfung, Foto-Rekodierung, Schutz konkurrierender Storage-Schreibvorgänge, Upload- und Meldungslimit sowie wiederaufnehmbare Löschung bleiben die Grundlage. |
| P1 Altbestand | Das Kompatibilitätsprofil für historische URLs und den alten Bucket wird für eine leere Beta nicht benötigt. Daten, alte Uploadlinks und Objekte aus Produktion werden nicht importiert. |
| P2.1 / P3.1 | Layout, CSS, Logo, Navigation, Meldeassistent und Offline-Vorschau bleiben im Repository unverändert. Der separate Beta-Build ergänzt An- und Abmeldung und verwendet native Browser-Geolokalisierung und Dateiauswahl. |
| Geocoding-Bereinigung | Übernimmt die separaten HTTP-Fehler, den korrigierten UTC-Stundenzähler und das transaktionale Zurückrollen bei abgewiesenen Anfragen. Zusätzlich gilt das strengere P0-Tagesbudget. |
| P3.2, Commit `a69982b` | Derselbe regionale Regelcode läuft lokal im Beta-Browser. Die Behördenseite kann als gewöhnlicher externer Link geöffnet werden. Übermittelt werden dabei keine Meldungsfelder. |

Sign-ins sind auf administrativ angelegte E-Mail/Passwort-Konten mit aktiver Freigabe in der privaten Datenbanktabelle beschränkt. Geschützte RLS-Regeln und die Edge Functions prüfen denselben aktuellen Freigabestand. Gastanmeldung und Selbstregistrierung sind im lokalen Profil deaktiviert. Ein Foto ist über den privaten Bucket nur für die berechtigte serverseitige Funktion abrufbar. Die Funktion prüft Besitz und Status, rechnet Uploads serverseitig zu JPEG ohne EXIF um und liefert Fotos mit `no-store` aus. Sie stellt keine signierten öffentlichen Links aus.

GPS wird vom Smartphone-Browser erfasst. Nach „Adresse ermitteln“ werden über den Server nur Koordinaten an Geoapify gesendet. Die Adresse bleibt korrigierbar. Der Assistent behält die vorhandene Datensparsamkeits- und Quellenangabe. Unter „Meldungen“ stehen Nummer, Status und Löschfunktion. Die Löschung entfernt Objekt und Bildzeile vor der endgültigen Meldungslöschung. Ein begonnenes Löschen lässt sich über die vorhandene Wiederaufnahme abschließen. Geräte-Caches und bereits vom Nutzer kopierte Inhalte liegen außerhalb des Löschvorgangs.

## Lokalen Build erzeugen

Node.js 24 und der gepinnte SDK-Lockfile sind Voraussetzung.

```sh
npm ci --prefix p0-local
node beta/build.mjs /tmp/trashwatch-beta
```

Der Ausgabeordner muss neu sein. `web/` enthält den statischen Browser-Build und das lokal gebündelte SDK. `supabase/` enthält die lokale Konfiguration, Migrationen und Funktionen. `beta-config.json` wird je Umgebung separat in `web/` angelegt und enthält nur `url`, `projectRef` und einen `sb_publishable_…`-Schlüssel. Browser und Edge Functions lehnen den bekannten Produktions-Ref ab. Service- und Geoapify-Schlüssel gehören weder in `web/` noch ins Repository.

Für einen rein lokalen Supabase-Test `supabase start --workdir /tmp/trashwatch-beta` ausführen. Die Stack-Konfiguration erwartet die lokalen Ports 54321 und 54322. Die Funktionen lokal mit `supabase functions serve --workdir /tmp/trashwatch-beta --env-file /pfad/zur/lokalen-test.env` ausführen. Die Datei enthält `BETA_PROJECT_REF=local` und `BETA_APP_ORIGIN=http://127.0.0.1:8000`. Für den Integrationstest bleibt `GEOAPIFY_API_KEY` ungesetzt. Die lokale Web-App kann mit `node beta/serve.mjs /tmp/trashwatch-beta/web` am Loopback gestartet werden.

## Spätere private Veröffentlichung

1. Einen eigenständigen Supabase-Free-Slot und ein neues Projekt ohne Produktionsdaten bestätigen. Das vorbereitete SQL ausschließlich auf dieses leere Projekt anwenden. Anonyme Anmeldungen und neue Selbstregistrierungen im Hosted-Dashboard ausschalten. Die lokale TOML setzt diese Hosted-Einstellungen nicht.
2. Benannte Testkonten administrativ mit verifizierter E-Mail und einem individuellen starken Passwort anlegen. Die jeweilige UUID in `p0_private.beta_testers(user_id)` aufnehmen. Passwörter über einen bestehenden geschützten Kanal übergeben. Für einen Entzug zuerst die Freigabezeile entfernen. Vor dem Löschen des Auth-Kontos dessen Meldungen und Fotos bereinigen. Offene Löschungen kann der Betreiber über den servicegeschützten `sweep`-Vorgang abschließen. Den Service-Schlüssel ausschließlich serverseitig benutzen.
3. Über eine bestehende, geeignete kostenlose Tailscale-Personal-Umgebung den Beta-Webserver privat bereitstellen. Testgeräte müssen im berechtigten Tailnet angemeldet sein. Auf einem vorhandenen Rechner `node beta/serve.mjs /pfad/zur/beta/web` starten und mit **Tailscale Serve** über den Loopback-Port 8000 und eine HTTPS-Adresse im Tailnet erreichbar machen. Zugriff auf Tester beschränken, Funnel deaktiviert lassen und die Erreichbarkeit von einem nicht freigegebenen Gerät prüfen. Der Rechner muss für Feldtests eingeschaltet bleiben. Das statische App-Frontend ist im GitHub-Entwicklungsbranch als Quellcode verfügbar. Konten und Meldungen bleiben durch Auth und RLS geschützt.
4. Supabase `SITE_URL` und die erlaubte Browser-Origin auf die exakte HTTPS-Adresse setzen. Edge-Secrets für `BETA_APP_ORIGIN`, `BETA_PROJECT_REF` und einen separaten Free-Schlüssel `GEOAPIFY_API_KEY` setzen. Die Konfiguration der beiden Edge Functions nutzt die Anwendungsprüfung des JWT über `auth.getUser(token)` bei jedem Aufruf und die Freigabeprüfung. Höhere Dienstrechte bleiben auf dem Server. Erst in dem ausdrücklich genehmigten Testprojekt die beiden erzeugten Funktionen bereitstellen und die öffentliche Browser-Konfiguration einstellen.
5. Als Freigabeprüfung mit zwei Testkonten und einem nicht freigegebenen Konto GPS, Geoapify, Kamera/Galerie, Upload, EXIF-Entfernung, Liste, Abmeldung, Fremdzugriff und vollständiges Löschen auf echten Geräten prüfen. Fotos mit Personen oder Kennzeichen vermeiden. Löschung aus Live-Storage und Datenbank prüfen. Etwaige Anbieter-Backups und Protokolle haben eigene Aufbewahrungsregeln. Den Geoapify-Schlüssel getrennt halten und die Hinweise zur Datenverarbeitung für die Testgruppe prüfen. Echte Koordinaten werden erst bei diesem genehmigten Feldtest übertragen.

## Kosten und Schutzgrenzen

| Dienst | Kostenloser Rahmen und Konsequenzen |
| --- | --- |
| Supabase Free | Bis zu zwei kostenlose Projekte pro Konto gemäß Anbieterbedingungen, typischerweise 500 MB Datenbank je Projekt, 1 GB Storage, 5 GB regulärer Egress und 500.000 Edge-Aufrufe pro Kontingentzeitraum. Verbrauch und Zurechnung im Dashboard prüfen. Inaktive Projekte können nach einer Woche pausieren. Bild-Codec unter dem gehosteten CPU-Limit von 2 Sekunden auf echten Geräten prüfen. |
| Geoapify Free | 3.000 Credits pro Tag, ein Reverse-Geocoding-Aufruf entspricht einem Credit. Kostenlose Kontingente können über Schlüssel eines Kontos geteilt sein. Weitere Free-Auflagen und die erforderliche Quellenangabe beachten. Kein Upgrade und keine Überziehungsoption buchen. |
| Tailscale Personal | Laut Anbieter bis zu sechs kostenlose Nutzer im persönlichen Tailnet. Nur bei Eignung nach den Planbedingungen verwenden. Der dauerhaft erreichbare Rechner und Internetzugang müssen bereits vorhanden sein. |

App-Budgets in UTC: fünf Meldungen pro Konto und 200 insgesamt pro Tag, zehn Uploads pro Konto und 300 insgesamt pro Tag, zehn Geocoding-Aufrufe pro Konto und 300 insgesamt pro Tag. Zusätzlich bleiben die ursprünglichen Stundengrenzen erhalten. Die Beta begrenzt den aktiven Bestand auf 300 Meldungen. Bei einem privaten Objekt von höchstens 1,5 MiB je Meldung sind das höchstens 450 MiB regulärer Fotobestand. Wiederholte Bildabrufe und ungültige Edge-Aufrufe zählen gegebenenfalls trotzdem gegen Anbieter-Egress bzw. Invocation-Kontingente. Vor Erreichen eines Kontingents den Feldtest pausieren. Die App-Budgets sind keine Rechnungsobergrenze für ein späteres kostenpflichtiges Konto.

Die lesende Kontoabfrage zeigte eine sichtbare Supabase-Free-Organisation mit einem bestehenden Projekt. Ein zweiter Free-Slot erscheint damit möglich. Die tatsächliche Verfügbarkeit sowie der aktuelle Verbrauch von Supabase und Geoapify sind vor Freigabe im Dashboard zu bestätigen.

Offizielle Angaben: [Supabase-Abrechnung](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Edge-Limits](https://supabase.com/docs/guides/functions/limits) · [Auth-Konfiguration](https://supabase.com/docs/guides/auth/general-configuration) · [Geoapify-Tarife](https://www.geoapify.com/pricing/) · [Reverse-Geocoding-Abrechnung](https://apidocs.geoapify.com/docs/geocoding/reverse-geocoding/) · [Tailscale Free](https://tailscale.com/docs/account/manage-plans/free-plans-discounts) · [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

## Tests

127 Node-Tests und sechs Deno-Tests bestanden. Der lokale HTTP-Server lieferte die vorgesehenen Sicherheitsheader und lehnte Backend-Pfade ab. Die Prüfung der Produktionsabhängigkeiten per npm audit meldete keine bekannten Schwachstellen.

```sh
TRASHWATCH_BETA_STACK=/tmp/trashwatch-beta NODE_PATH="$PWD/p0-local/node_modules" \
  node --test beta/security.test.mjs tests/authority.mjs tests/browser.mjs tests/photo.mjs tests/sql.mjs tests/p1-sql.mjs \
  geocoding-review/function.test.cjs geocoding-review/limiter.test.cjs
TRASHWATCH_BETA_STACK=/tmp/trashwatch-beta deno test --allow-env --allow-read beta/edge.test.ts tests/edge_test.ts
TRASHWATCH_BETA_STACK=/tmp/trashwatch-beta node --test beta/integration.test.mjs
```

Die Deno-Prüfung verwendete den echten Edge- und SDK-Code mit synthetischen HTTP-Antworten. Die SQL-Prüfung lief in einem isolierten PostgreSQL-basierten PGlite-Profil. Der vollständige lokale Supabase-Stack konnte im Entwicklungscontainer wegen Registry- und Speichergrenzen nicht starten. Der spätere P3.4-Lauf auf einem isolierten kostenlosen GitHub-Runner bestand den End-to-End-Test. [P3.4-Freigabeanleitung](FREIGABE.md)

Der letzte Befehl erfordert den frischen lokalen Supabase-Stack und laufende Funktionen ohne echten Geoapify-Schlüssel. Der Test legt ausschließlich synthetische Konten im lokalen Stack an. Die gehostete Beta, echte Geoapify-Aufrufe und reale Smartphone-Feldtests gehören zur späteren Freigabe.

TrashWatch verfolgt Müll – keine Menschen.

# P3.6 · Vorbereitung der geschlossenen Smartphone-Beta

Ausgangsbasis `954740e`. Die [P3.5.2-Abnahme](P352_ABNAHME.md) und ihr erfolgreicher isolierter Supabase-Lauf gelten für den unveränderten App- und Backendcode. P3.6 ergänzt den lokalen Hosting-Build, die Vorprüfung und den [Android-Abnahmebogen](P36_ANDROID.md).

## Hosting und Zugang

Der vorgesehene Host ist eine kostenlose HTTPS-Adresse des Workers unter `workers.dev`. Der Worker prüft dank `run_worker_first = true` jede App-Datei und die zugelassenen API-Wege. Der Anmeldebildschirm ist öffentlich erreichbar. App, Assets, Meldungen und Fotos bleiben hinter der Sitzung und der separaten Supabase-Freigabe. Ausschließlich administrativ angelegte und in `p0_private.beta_testers` freigegebene Konten erhalten App-Zugang. Öffentliche und anonyme Registrierung sind aus. Ein Einladungslink, eine unauffällige URL oder ein gemeinsames Passwort sind keine Zugangskontrolle.

Cloudflare Access und eine eigene Domain sind für diesen Weg entbehrlich. Falls die Anmeldeseite selbst unsichtbar sein soll, benötigt die Beta eine zusätzliche äußere Zugriffsschicht, deren kostenlose Verfügbarkeit separat geprüft werden muss. Im vorbereiteten Paket sind `workers_dev` und `preview_urls` beide deaktiviert. Es sind keine zusätzlichen Routen konfiguriert. Das Hosting-Paket benötigt im Browser keine Supabase-Konfigurationsdatei.

## Jetzt lokal reproduzieren

```sh
npm ci --prefix p0-local
node beta/hosting/prepare.mjs /tmp/trashwatch-p36
node --test beta/hosting/worker.test.mjs beta/hosting/free-preflight.test.mjs
```

Der Zielordner muss neu sein. Die Vorbereitung führt keine Cloud-Befehle aus und kopiert keine Zugangsdaten. `web/` und `supabase/` bleiben getrennt. Das Arbeitsverzeichnis des Wranglers ist anschließend der erzeugte Zielordner.

Optional Wrangler `4.171.0` lokal installieren oder eine bereits geprüfte Installation verwenden. Die folgenden Befehle brauchen weder ein Cloudflare-Login noch Supabase-Zugangsdaten. `check startup` erzeugt intern nur einen Dry-Run-Build und ein lokales CPU-Profil. Der Funktionsstart bindet ausschließlich an Loopback. Das Zertifikat gilt für diesen lokalen Test.

```sh
cd /tmp/trashwatch-p36
WRANGLER_SEND_METRICS=false wrangler check startup --outfile /tmp/trashwatch-startup.cpuprofile
WRANGLER_SEND_METRICS=false wrangler dev --local --local-protocol https --ip 127.0.0.1 --port 8796 \
  --var BETA_APP_ORIGIN:https://127.0.0.1:8796 \
  --var BETA_PROJECT_REF:abcdefghijklmnopqrst \
  --var SUPABASE_URL:https://abcdefghijklmnopqrst.supabase.co \
  --var SUPABASE_PUBLIC_KEY:sb_publishable_synthetic
```

In einem zweiten Terminal aus dem Repository `bash beta/hosting/local-smoke.sh` einmal gegen einen frisch gestarteten lokalen Prozess ausführen. Die Eingaben sind synthetisch und enden vor einem Supabase-Aufruf. Die Regression wurde bewusst auf den Worker und das neue Hosting-Paket begrenzt.

## Cloudflare Free vorab und nach Freigabe

| Grenze | Ergebnis der Vorprüfung |
| --- | --- |
| 20.000 statische Dateien je Version, 25 MiB pro Datei | 11 Dateien. Größte Datei 274.130 Bytes. |
| 64 MiB unkomprimierter Worker | Wrangler meldete 10,67 KiB unkomprimiert und 3,75 KiB gzip. Gzip ist eine Vergleichsgröße. |
| Bis zu 50 externe Subrequests je Anfrage | Erfolgreiche Anmeldung sechs, typischer API-Proxy drei. Automatisierte Worker-Tests decken den Auth-Pfad ab. |
| Rate-Limit-Binding | Im lokalen Wrangler-Lauf waren direkte Datei- und API-Aufrufe gesperrt. Die sechste synthetische Anmeldung derselben Test-IP erhielt HTTP 429. Die gemeinsame Datenbankgrenze über verschiedene IPs wurde bereits in P3.5.2 isoliert geprüft. |
| Startbudget eine Sekunde | Ein lokales Wrangler-Startprofil zeigte 26,8 ms aktive Zeit im kleinen Sample. Die gehostete Startzeit kann abweichen. |
| 10 ms CPU je HTTP-Anfrage, 128 MB je Isolate, 100.000 Anfragen je UTC-Tag | Produktionsnahe CPU und Speicher unter Parallelität sowie der tatsächliche Kontoverbrauch bleiben für die spätere Freigabeprüfung offen. Assets durchlaufen den Worker und verbrauchen Anfragekontingent. |

[Cloudflare Worker Limits](https://developers.cloudflare.com/workers/platform/limits/) · [Rate Limiting Binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) · [Workers-Preise](https://developers.cloudflare.com/workers/platform/pricing/)

## Was der Projektinhaber persönlich erledigt

### Vor der separaten Veröffentlichungsfreigabe

1. **Tarife im eigenen Konto prüfen.** Cloudflare Workers Free und eine verfügbare `workers.dev`-Adresse bestätigen. Bei Supabase den zweiten kostenlosen Projektplatz im Dashboard bestätigen. Die lesende Abfrage am 7. Dezember 2026 zeigte eine Free-Organisation mit einem aktiven Projekt. Die Quote anderer berechtigter Mitglieder ist daraus nicht vollständig ableitbar. Bei Geoapify das Free-Kontingent und bereits genutzte Credits prüfen. Bei Upgrade-, Zahlungs- oder Zusatzproduktaufforderung stoppen.
2. **Tester und Testgeräte festlegen.** Zwei konkrete eingeladene Personen oder getrennte Testidentitäten, zwei Android-Geräte oder getrennte Chrome-Profile, einen sicheren Zugangskanal und einen abgesprochenen unkritischen Testort festlegen. Private Wohnadressen und Fotos mit Personen oder Kennzeichen für den Test vermeiden.
3. **Freigabe erteilen, sobald die Voraussetzungen stimmen.** Die nachfolgenden Schritte erst dann ausführen. Bis dahin bleibt die Anwendung unveröffentlicht.

### Erst nach der späteren Veröffentlichungsfreigabe

4. **Ein neues, leeres Supabase-Free-Projekt anlegen.** Region und Namen im Dashboard wählen und den neuen Projekt-Ref gegen die Zielkonfiguration abgleichen. Nur dort die erzeugten Migrationen anwenden und die beiden Edge Functions bereitstellen. Im Auth-Dashboard E-Mail/Passwort anlassen, öffentliche Registrierung und Gastanmeldung ausschalten. Die Site URL auf die später verwendete HTTPS-Origin setzen. Keinen bestehenden Stack verknüpfen und keine Produktionsdaten kopieren.
5. **Secrets und Testkonten einrichten.** Im Cloudflare-Konto Worker-Secrets und im Supabase-Projekt Edge-Secrets gemäß [Provisionierungsanleitung](README.md) setzen. Den Geoapify-Free-Schlüssel nur im Edge-Backend hinterlegen. Zwei E-Mail-Konten administrativ anlegen, die daraus abgeleiteten Supabase-Passwörter hinterlegen und die beiden UUIDs separat in der Testerliste freigeben. Ausschließlich die ursprünglichen individuellen Worker-Passwörter über den geschützten Kanal an die Tester geben.
6. **Genau eine HTTPS-Adresse freigeben.** Im separaten Hosted-Build die vorgesehene `workers.dev`-Adresse aktivieren. Vor Freigabe kontrollieren, dass Worker-, Edge- und Supabase-Site-Origin exakt übereinstimmen und Vorschau-URLs aus bleiben. Im privaten Browserfenster direkten App-, Asset- und API-Zugriff ohne Anmeldung prüfen. Erst dann die private Testgruppe informieren.
7. **Abnahme und Kostenkontrolle durchführen.** Den [Android-Abnahmebogen](P36_ANDROID.md) ausfüllen. Den Feldtest bei fehlgeschlagenen Schutzprüfungen, Limits oder Kostenhinweisen sofort pausieren. Bei Zugriffsende die Freigabe aus der Datenbank entfernen und Bereinigung sowie erneute Abweisung kontrollieren.

## Kosten und Schutzmaßnahmen

| Quelle | Kostenloser Rahmen und Schutz |
| --- | --- |
| Cloudflare | Nur Workers Free und die Anbieter-Subdomain. Keine eigene Domain, kein Paid-Plan, keine kostenpflichtigen Bindings, Log-Exporte oder Abonnements aktivieren. Das 100.000er Tageslimit ist kontoweit. Viel anonymer Traffic kann die Erreichbarkeit einschränken. |
| Supabase | Maximal zwei aktive Free-Projekte nach Kontoregeln, üblicherweise 500 MB DB und 1 GB Storage je Free-Projekt, 5 GB regulärer Egress und 500.000 Edge-Aufrufe im Abrechnungszeitraum. Dashboard-Zurechnung prüfen. App-seitig bleiben 300 aktive Meldungen und bis zu 450 MiB regulärer Fotobestand begrenzt. Wiederholte Bildabrufe können zusätzlichen Egress verbrauchen. Inaktive Projekte können pausieren. |
| Geoapify | 3.000 Free-Credits pro Tag, ein Credit pro Reverse-Geocoding-Anfrage. Das Kontingent kann zwischen Projekten geteilt sein. Die App begrenzt auf 300 Adressanfragen pro UTC-Tag. Quellenangaben sichtbar lassen. |
| Weitere Kostenquellen | Keine kostenpflichtigen Runner, SMTP-Dienste, Zertifikate, Domains oder App-Store-Veröffentlichung. Mobile Datennutzung unterliegt dem Tarif des Testgeräts. Für Tests möglichst vorhandenes WLAN nutzen. |

Vor Start und während der Testtage alle relevanten Dashboard-Zähler prüfen und spätestens bei 70 % eines genutzten Free-Kontingents weitere Testläufe pausieren. Diese Schwelle ist eine Freigaberegel für den Betreiber. Sie ist keine kontoweite technische Ausgabensperre. Die Vorbereitung bucht keine Dienste und enthält keinen automatischen Upload.

[Supabase-Abrechnung](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Free-Projektregeln](https://supabase.com/docs/guides/platform/billing-faq) · [Geoapify-Tarife](https://www.geoapify.com/pricing/) · [Kosten je Reverse-Geocoding-Anfrage](https://apidocs.geoapify.com/docs/geocoding/reverse-geocoding/)

# P3.5.2 · Wiederaufnahme der Sicherheitsabnahme

Ausgangspunkt war der Remote-Stand `a6ada91` des Branches `trashwatch-p3.5.2-auth`. Das dortige [Pausenprotokoll](P352_PAUSENSTAND.md) bleibt als historischer Stand erhalten. Der Worker-Lauf war grün. Der [Supabase-Workflow](https://github.com/Hermanson-Watch/trashwatch/actions/runs/47089459808) brach vor dem Stack-Start in den Sicherheitsprüfungen ab. P3.4 hatte den App-Ablauf bereits isoliert geprüft. Eine erneute Gesamtabnahme ist hier erforderlich, weil der Auth-Pfad und die serverseitige Sitzungsprüfung geändert wurden.

## Nachgewiesene Befunde und Korrekturen

- SQL-Funktionsdelimiter und der Konflikt zwischen Spalten- und Parameternamen im Login-RPC verhinderten eine grüne Gesamtprüfung. Die Funktionen sind korrigiert.
- Der Worker gab zuvor das Zugriffstoken aus dem HttpOnly-Cookie in einer JSON-Antwort an JavaScript weiter. Die Browser-App erhält jetzt nur die Nutzer-ID. Ein Same-Origin-Proxy lässt ausschließlich die benötigten Meldungs-, Bild- und Geocoding-Endpunkte zu. Aufrufe mit Browser-Bearer oder zusätzlichem API-Pfad erhalten allein dadurch keinen Zugriff.
- Für regulär provisionierte Beta-Konten trennt eine serverseitige HMAC-Ableitung das Worker-Passwort vom gespeicherten Supabase-Passwort. Das eingegebene Testerpasswort kann am direkten Supabase-Passwortendpunkt keinen Login auslösen. Zusätzlich zu der pro Cloudflare-Standort wirkenden IP-Regel setzt PostgreSQL die gemeinsamen Konto-, IP- und Gesamtbudgets durch. [Provisionierung und Grenzen](README.md)
- Die Sitzungsprüfung berücksichtigt eine vorhandene serverseitige Ablaufzeit. Bei Abmeldung wird die Beta-Sitzung vor der Bestätigung widerrufen. Neue Zugriffe mit dem alten Token werden auch direkt an der Beta-Datenbank und den Edge Functions abgewiesen. Bereits laufende Anfragen können noch fertig werden.

## Abgrenzung der Tests

Die 133 lokalen Node-Tests und sechs Deno-Tests waren erfolgreich. Der Worker-Test zählt sechs Supabase-Aufrufe für eine erfolgreiche Anmeldung. Der Proxy streamt Medien und delegiert die Bildaufbereitung an Supabase. Damit ist das dokumentierte Cloudflare-Limit von 50 Subrequests pro Request mit Abstand eingehalten. Die gehostete CPU-Grenze von 10 ms und die kontoweite Grenze von 100.000 Requests pro Tag lassen sich ohne Deployment und echten Traffic nicht empirisch bestätigen. Die Cloudflare-IP-Regel ist standortbezogen und ergänzt den zentralen SQL-Limiter. [Workers Free Limits](https://developers.cloudflare.com/workers/platform/limits/) · [Rate Limiting Binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

### GitHub Actions

Der [Worker-Lauf](https://github.com/Hermanson-Watch/trashwatch/actions/runs/47782764324) und der [isolierte Supabase-End-to-End-Lauf](https://github.com/Hermanson-Watch/trashwatch/actions/runs/47782764491) zum Commit `bade5ff` bestanden. Im Supabase-Stack lief die Worker-Integration gegen echte lokale GoTrue-, PostgREST-, Storage- und Edge-APIs. Das Konto-Budget griff über unterschiedliche Quell-IP-Adressen hinweg und das Testerpasswort wurde an der direkten Supabase-Passwortschnittstelle abgewiesen. Der Test bestätigte abgegrenzte Meldungen und Fotos für zwei Nutzer, EXIF-Entfernung, vollständige Löschung, Ablehnung einer manipulierten Signatur und einer abgelaufenen serverseitigen Sitzung und den sofortigen Entzug der Beta-Zugriffsrechte bei Abmeldung. Supabase lehnte das alte Token am Edge-Eingang bereits mit HTTP 401 ab. Der Worker wies erneute Datei- und API-Aufrufe mit dem alten Cookie ab. Ein echter Cloudflare-Worker, echte Geoapify-Aufrufe und reale Smartphones waren an diesem Lauf nicht beteiligt.

Die Feldabnahme mit realem HTTPS-Origin, Smartphone, Geoapify-Schlüssel und kontobezogenen Free-Kontingenten bleibt offen. Der Branch ändert keine bestätigten Design-Dateien. Produktion, Deployments und `main` wurden nicht verändert.

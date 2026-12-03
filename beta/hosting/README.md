# P3.5.1 – Vorbereitung, keine Veröffentlichung

Build ausschließlich aus 95fac5482484673527d974f70e6d19048da495c5 (erfolgreicher Lauf 46892333864). Review a0ccd27 ändert nur Dokumentation. Node 24, npm ci --prefix p0-local, node beta/build.mjs NEUER_AUSGABEORDNER. Ausgabe außerhalb des Repositorys halten. wrangler.toml neben web/ kopieren, _headers nach web/_headers. Keine automatische CI-Bereitstellung. workers_dev und preview_urls sind absichtlich false. Erst nach separater Freigabe und geprüfter Access-All-traffic-Regel für den einzelnen Worker die workers.dev-Adresse aktivieren. Vor App-Upload ausschließlich harmlosen Platzhalter verwenden und Zugriff ohne Anmeldung einschließlich direkter Assets prüfen.

## Sperren vor Deployment
- Supabase Organisation Free bestätigt, ein aktives Projekt sichtbar. Zweiten Slot und 0 EUR im Dashboard bestätigen; separates leeres Projekt Frankfurt, keine Produktionsdaten kopieren. Keine Migration oder Funktion auf bestehendem Projekt ausführen.
- Cloudflare Workers Free und Zero Trust Free im Konto bestätigen; keine bezahlten Optionen. Access Allow ausschließlich zwei explizite E-Mail-Adressen, One-time PIN, keine Bypass-Regel, keine zusätzliche Route. Keine Preview-URLs.
- Geoapify Free und aktuellen Verbrauch im Dashboard bestätigen; separater Beta-Key, keine kostenpflichtige Option. Vor 70 Prozent Kontingentverbrauch pausieren; vorhandene App-Limits bleiben unverändert.
- Hosted Auth: E-Mail-Anbieter aktiv, öffentliche Registrierung und anonyme Anmeldung aus. Zwei administrativ erstellte bestätigte Konten; UUIDs in p0_private.beta_testers. Keine echten Adressen oder Passwörter in Git.
- Nur im neuen Beta-Projekt: BETA_PROJECT_REF, BETA_APP_ORIGIN und GEOAPIFY_API_KEY als Edge-Konfiguration. Service-Schlüssel ausschließlich Backend. Exakte HTTPS-Origin für Auth und CORS. Browser beta-config.json enthält nur url, projectRef, publishableKey gemäß bestehendem Validator; außerhalb Git erzeugen. Keine .env oder Schlüssel committen.
- Bestehende Migrationen, RLS, private Fotos, JPEG/EXIF, Limits und Löschung unverändert übernehmen. Keine Produktionsdatenbank kontaktieren.
- Vor Feldfreigabe Android/iOS, GPS erlaubt/verweigert, Geoapify, Kamera/Galerie, HEIC, Fremdzugriff, Widerruf, Löschung und schwache Verbindung testen. Keine Personen/Kennzeichen fotografieren. Attribution und Datenschutz prüfen.

Status: Kontoverbrauch und Testeridentitäten offen. Keine Cloud-Ressource angelegt, kein Deployment. Diese Dateien sind Vorlagen, nicht live angewandte Regeln. Siehe beta/FREIGABE.md.

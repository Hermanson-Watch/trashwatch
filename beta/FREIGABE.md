# TrashWatch P3.4 · Abschlussprüfung und private Freigabe

Ausgangspunkt ist `c5081e5`. Der Prüfbranch baut die Beta separat und verändert weder das bestätigte Design noch das Verhalten der vorhandenen App. Für diese Prüfung wurden keine Cloud-Projekte angelegt, keine Dienste gebucht und keine App veröffentlicht.

## 1. Speicherproblem und kostenloser Testweg

- Der lokale Docker-Daemon verwendet `vfs`. Dieses Verfahren erstellt vollständige Kopien von Schichten und benötigt deutlich mehr Speicher als Copy-on-Write-Treiber. `docker system df` meldete drei Images mit insgesamt rund 1,15 GB und weder Container noch Volumes. Das beobachtete Workspace-Dateisystem hatte noch rund 1,3 GiB frei und ausreichend Inodes. Die Zahl für den Workspace ist eine Beobachtung des verfügbaren Dateisystems und keine getrennte Messung des Daemon-Speicherlimits.
- Beim Supabase-Image `postgres:17.6.1.106` meldete die ECR-Registry nach Wiederholungen `toomanyrequests: Rate exceeded`. Der alternative Download aus Docker Hub erreichte das Entpacken, scheiterte dort aber mit `no space left on device`. Registry-Drosselung und fehlender Platz waren zwei getrennte beobachtete Ergebnisse. Ein anderer Registry-Endpunkt allein löst das Speicherproblem nicht.
- Keine bestehende Docker-Ressource und kein Projekt wurde gelöscht. Die Option `supabase stop --no-backup` und globale Docker-Bereinigungsbefehle sind für diesen Prüfweg entbehrlich.
- Der Workflow `.github/workflows/trashwatch-beta-e2e.yml` verwendet einen kostenlosen Standardrunner des öffentlichen GitHub-Repositories und startet dort einen lokalen Supabase-Stack. Er braucht keine Cloud-Zugangsdaten, verwendet nur synthetische Konten und kann keine App bereitstellen. Auf einem eigenen Rechner mit geeignetem Docker-Speicher lässt sich derselbe Test aus [beta/README.md](README.md) wiederholen.
- Quellen: [Docker VFS](https://docs.docker.com/engine/storage/drivers/vfs-driver/) · [GitHub Standardrunner und Free-Nutzung](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

### Testergebnis

Der kostenlose Standardrunner konnte die Supabase-Images über GHCR beziehen und den isolierten Stack starten. Der erste Lauf mit erreichbarem Stack fand einen Fehler in der lokalen Auth-Konfiguration. Der Supabase-CLI-Schalter `auth.email.enable_signup` aktiviert den E-Mail-Anbieter. Ist er ausgeschaltet, scheitert auch die Passwortanmeldung administrativ angelegter Nutzer. In der korrigierten Konfiguration ist der Anbieter an, während die globale Registrierung und anonyme Anmeldung gesperrt bleiben.

Der vollständige End-to-End-Test war mit Commit `95fac54` erfolgreich. Zwei freigegebene Konten erstellten je eine Meldung und luden ein Foto hoch. Jedes Konto sah nur seine eigene Meldung und das eigene Foto. Die Antwort beim Anlegen wurde auf Meldungsnummer und Status geprüft. Fremdzugriff und Fremdupload wurden abgewiesen. Ein fremder Löschversuch ließ die Meldung samt Foto erhalten. Ein drittes, gültig angemeldetes, aber nicht freigegebenes Konto erhielt keinen Zugriff. Die Prüfung deckte EXIF-Entfernung, gesperrte signierte Foto-URLs, die Löschung über Storage und das Fehlen der zugehörigen Objekte, Storage-Metadaten, Bildzeilen und Meldungen ab. Zusätzlich bestanden lokal 127 Node-Tests und sechs Deno-Tests. Der End-to-End-Test verwendet keinen echten Geoapify-Schlüssel. [Protokoll des GitHub-Laufs](https://github.com/Hermanson-Watch/trashwatch/actions/runs/46892333864)

## 2. Zweiter kostenloser Supabase-Projektplatz

Die lesende Kontoabfrage am 2. Dezember 2026 zeigte eine sichtbare Organisation im Free-Plan mit einem aktiven Projekt. Supabase erlaubt laut Abrechnungs-FAQ zwei aktive Free-Projekte. Es zählt auch die Quote anderer Owner oder Admins der Organisation. Nach den sichtbaren Daten ist ein zweiter Platz plausibel. Eine verbindliche Zusage lässt sich aus dieser lesenden Abfrage allein nicht ableiten. Vor einer späteren Freigabe die Projektauswahl im Dashboard prüfen und bei Tarif- oder Zahlungsanforderung abbrechen. [Supabase-Abrechnungs-FAQ](https://supabase.com/docs/guides/platform/billing-faq)

## 3. HTTPS-Hosting ohne eigenen Dauerbetrieb

| Variante | Zugangsschutz | Ergebnis |
| --- | --- | --- |
| Cloudflare Workers Static Assets und Access auf `workers.dev` | Access für den einzelnen Worker auf **All traffic** stellen. Namentliche E-Mail-Freigabe, beispielsweise per One-Time PIN. Version- und Preview-URLs deaktivieren oder ebenfalls prüfen. | Bevorzugte Option. Statische Dateien und automatisch verwaltetes HTTPS auf einer Anbieter-Subdomain. Zero Trust Free ist für bis zu 50 Nutzer dokumentiert. [Worker Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [Statische Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) · [Free-Tarif](https://www.cloudflare.com/plans/zero-trust-services/) |
| Netlify Free | Private Projekte sind im Free-Plan auf den Team Owner beschränkt. | Für mehrere benannte externe Tester bietet der kostenlose Hosting-Zugang nach dokumentierten Regeln keine ausreichende private Freigabe. [Projekt-Sichtbarkeit](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/) |
| Vercel Hobby | Vercel Authentication unter Standard Protection schützt Vorschauen, lässt aber die Produktionsdomain öffentlich. | Als geschützte Vorschau nur bei separat bestätigtem Testerzugang und ausschließlich harmloser Produktionsseite in Betracht ziehen. Für diese Beta ist Cloudflare einfacher eindeutig abzugrenzen. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection) |

Supabase selbst bleibt für Auth und Daten zuständig. Auch hinter Cloudflare wird der Zugriff deshalb in Supabase separat pro Testkonto und Meldung geprüft. Beim Einrichten nur Free-Optionen wählen und bei Aufforderung zu Tarifwechsel, kostenpflichtigen Zusatzdiensten oder der Buchung einer Domain stoppen.

## 4. Private Veröffentlichung nach ausdrücklicher Freigabe

1. **Lokalen Test abschließen.** In GitHub Actions den grünen Lauf des konkreten Commits prüfen. Diese Anleitung erst nach erfolgreicher Prüfung für eine Freigabe verwenden. Zwei getrennte Testidentitäten, eine nicht freigegebene Identität sowie iOS und Android für die Abnahme einplanen.
2. **Leeres Free-Testprojekt anlegen.** Ein neues Projekt mit eigenem Ref verwenden. Projektname, Ref und freie Quote im Dashboard prüfen. Keine Tabellen, Auth-Konten oder Storage-Daten aus der bestehenden App importieren. Migrationen aus dem erzeugten Verzeichnis `supabase/migrations/` in der angegebenen Reihenfolge nur auf die leere Beta anwenden. Anonyme Anmeldung und öffentliche Registrierung im gehosteten Auth-Dashboard deaktivieren. Die lokale TOML übernimmt diese Einstellungen im Hosting nicht automatisch.
3. **Zugang einrichten.** Benannte Konten mit bestätigter E-Mail und jeweils individuellem Passwort administrativ anlegen. Die UUIDs in `p0_private.beta_testers` aufnehmen. Dieselben Testeradressen in einer Cloudflare-Access-Allow-Policy hinterlegen. Keine allgemeine E-Mail-Domain und keine Bypass-Regel freigeben. Die beiden Anmeldestufen sind unabhängig voneinander.
4. **Hosting vorbereiten.** In einem neuen Worker ein harmloses statisches Platzhalterdokument verwenden. In Workers & Pages den einzelnen Worker öffnen, **Access → All traffic** mit der Tester-Policy aktivieren, keine zusätzliche Route einrichten und unbenutzte Preview-URLs deaktivieren. Von einem privaten Browserfenster ohne Anmeldung prüfen, dass auch direkte URLs auf `/app.mjs` und `/beta-config.json` hinter dem Zugangsschutz liegen, sobald diese Dateien dort bereitstehen. Für den eigentlichen statischen Upload nur das erzeugte Verzeichnis `web/` verwenden. [Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/) · [Worker Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
5. **Geschützte App konfigurieren.** Mit `npm ci --prefix p0-local` und `node beta/build.mjs /pfad/zur/neuen-beta` bauen. In `web/beta-config.json` ausschließlich `url`, `projectRef` und den öffentlichen `sb_publishable_…`-Schlüssel des neuen Projekts setzen. Cloudflare unterstützt für statische Dateien eine `_headers`-Datei. Die Sicherheitsheader aus `beta/serve.mjs` für `/*` übernehmen. Die Supabase-Site-URL und das serverseitige Secret `BETA_APP_ORIGIN` auf die exakte HTTPS-Origin des Workers setzen. Die Funktionen mit `BETA_PROJECT_REF` des neuen Projekts und einem separaten kostenlosen Geoapify-Schlüssel vorbereiten. Service- und Geoapify-Schlüssel verbleiben im Backend. [Statische Sicherheitsheader](https://developers.cloudflare.com/workers/static-assets/headers/)
6. **Mit zwei Geräten und getrennten Konten abnehmen.** Erst die Access-Abweisung für Außenstehende prüfen. Tester A und B erstellen je eine harmlose Meldung mit Testfoto. Beide sehen ausschließlich ihre eigene Meldung samt Nummer und Status. GPS erlauben und einmal verweigern. Bei Zustimmung eine echte Adressermittlung mit geeignetem Testort auslösen. Kamera, Galerie, Upload und EXIF-Prüfung abdecken. Jede Person löscht ihre Meldung. Die verantwortliche Person überprüft das Fehlen der beiden Objekte und Datenbankeinträge. Ein entzogener Testzugang darf auch mit einer vorher gültigen Sitzung keinen neuen Zugriff erhalten.
7. **Feldtest öffnen und später schließen.** Erst nach dokumentierter Abnahme die URL an die benannten Tester weitergeben. Bei Problemen Access sperren, betroffene Freigaben aus der Datenbank entfernen und den Feldtest pausieren. Offene Löschungen bereinigen, bevor Auth-Konten entfernt werden. Verbrauch in den Free-Dashboards beobachten und bei Annäherung an eine Grenze pausieren.

Für das freigegebene Hosting kann eine Wrangler-Konfiguration neben dem erzeugten Verzeichnis `web/` liegen. Workername und aktuelles Kompatibilitätsdatum vor Verwendung mit der vorgesehenen Cloudflare-Konfiguration abgleichen.

```toml
name = "trashwatch-private-beta"
compatibility_date = "2026-12-02"
workers_dev = true
preview_urls = false

[assets]
directory = "./web"
```

Der Worker bleibt ein statisches Hosting-Ziel. Erst nach Einrichtung der Access-Regel soll das Verzeichnis mit Wrangler veröffentlicht oder im Dashboard hochgeladen werden. Die App bleibt bei einem fehlenden `beta-config.json` im Anmeldebildschirm. Die statischen Sicherheitsheader können wie folgt in `web/_headers` hinterlegt werden.

```text
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: geolocation=(self), camera=(self)
  Cache-Control: no-store
  X-Robots-Tag: noindex, nofollow
```

## 5. Offene Risiken vor Feldfreigabe

- Der kostenlos gehostete Testweg ersetzt keine Abnahme des späteren HTTPS-Origins, der Cloudflare-Policy, der Anbieter-Kontingente oder der produktiven Edge-Laufzeit. Eine Fehlkonfiguration von Zweit- oder Vorschau-URLs kann die äußere Zugangsebene umgehen. Die Supabase-Freigabe bleibt als unabhängige Schutzebene bestehen.
- Reale Standortfreigabe, Bildauswahl, HEIC-Verhalten, Upload bei schwacher Verbindung und CPU-Verbrauch bei großen Bildern müssen auf realen Geräten geprüft werden. Der Geoapify-Aufruf mit echtem Schlüssel sowie die Attribution und Datenschutzhinweise für die konkrete Testergruppe stehen aus.
- Backups, Anbieterprotokolle, bereits geladene oder separat kopierte Inhalte unterliegen eigenen Aufbewahrungsregeln. Für die Beta nur geeignete Testfotos ohne Personen und Kennzeichen verwenden.
- Free-Anbieter können Kontingente oder Bedingungen ändern. Ein Provider-Ausfall, geteilte Kontingente und das Pausieren inaktiver Supabase-Projekte können Feldtests unterbrechen.
- Der synthetische Test prüft die Besitzgrenze zwischen zwei Konten. Mehrere gleichzeitige Uploads/Löschungen auf realen Geräten und Wiederaufnahme nach einem Netzausfall gehören zur Feldabnahme.

**TrashWatch verfolgt Müll – keine Menschen.**

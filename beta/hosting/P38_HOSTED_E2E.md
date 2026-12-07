# P3.8 · Vorbereitung des ersten gehosteten End-to-End-Tests

Basis `55e1355`. Geprüft am 7. Dezember 2026. Dieses Dokument bereitet eine Veröffentlichung vor. Die erste Veröffentlichung braucht eine ausdrückliche Freigabe des Projektinhabers.

## Tatsächlicher Stand

**TrashWatch-Beta** `pzwdavhjpwhqbzavutyc`, Irland `eu-west-1`, gesund. Migration `20261207100327` ist vorhanden. Der Auth-Endpunkt meldet `disable_signup=true`, E-Mail aktiv und anonyme Anmeldung aus. Die Datenbank enthält null Auth-Nutzer, null freigegebene Tester, null Meldungen und null Fotos. `report-images` ist privat und akzeptiert JPEG bis 1.572.864 Bytes. Beide Edge Functions sind aktiv, Version 1. Die zurückgelesenen Quelldateien stimmen mit dem P3.7-Build überein. Ein Daten-API-Leseaufruf ohne Sitzung erhielt HTTP 401. Beide Edge-Aufrufe ohne Sitzung erhielten HTTP 403. Daraus lässt sich weder ein funktionsfähiger Hosted-Upload noch die aktuelle Edge-Origin ableiten.

## Security Advisors

| Meldung | Prüfung und konkretes Risiko |
| --- | --- |
| `rls_enabled_no_policy` für `p0_private.beta_login_attempts`, `p0_private.beta_revoked_sessions`, `p0_private.beta_testers` und `public.geocode_limits` | RLS ist aktiv. Katalogprüfung ergab für `anon` und `authenticated` auf allen vier Tabellen keine Tabellenrechte. Ohne Richtlinien gilt für gewöhnliche Clientrollen die Sperre. Geprüfte Dienstfunktionen greifen gezielt über Serverrechte zu. Öffentliche Policies würden hier die Schutzgrenze verändern. |
| `anon_security_definer_function_executable` und `authenticated_security_definer_function_executable` für `public.rls_auto_enable()` | Beide Rollen haben EXECUTE. Die Funktion gibt `event_trigger` zurück und ist an den aktiven DDL-Trigger `ensure_rls` gebunden. PostgreSQL-Event-Trigger laufen im DDL-Ereigniskontext, nicht als gewöhnliche SQL-Datenfunktion. Der Code lässt nur neu erstellte Tabellen in `public` zu, nutzt `pg_catalog` als Suchpfad und quotiert Bezeichner. Beide Clientrollen haben kein CREATE-Recht im Schema `public`. Damit ist anhand der geprüften Typ-, Code- und Rechte-Evidenz kein direkter Pfad ersichtlich, mit dem diese Rollen über die Funktion DDL auslösen könnten. Die großzügigen EXECUTE-Rechte bleiben dokumentiert. Bei neuen DDL-Rechten oder abweichender Plattformdefinition erneut prüfen. Keine Plattformfunktion wurde verändert. |
| `authenticated_security_definer_function_executable` für `public.beta_revoke_current_session()` | `anon` hat kein EXECUTE. Die Funktion nimmt keine Zielparameter an, leitet Nutzer und Sitzung aus dem von PostgREST angenommenen JWT ab und prüft Besitz, Ablauf und bestehenden Widerruf in `auth.sessions`. Danach schreibt sie nur die aktuelle Sitzung in die private Widerrufstabelle. Ein gültig angemeldetes Konto kann sich selbst sperren. Der geprüfte Weg zeigt keinen Fremdwiderruf. Gestohlene Sitzungen bleiben bis Ablauf oder Widerruf ein Risiko. Das serverseitige Widerrufsverhalten wird mit zwei Konten später nochmals abgenommen. |

Die Bewertung beruht auf lesenden Katalogabfragen und Codeprüfung. Sie ist kein Nachweis für künftige Konfigurationsstände. Ein legitimer, absichtlich gewährter Zugriff wird durch das Advisor-Signal weiterhin sichtbar. [PostgreSQL Event Trigger](https://www.postgresql.org/docs/17/event-triggers.html) · [Supabase Database Linter](https://supabase.com/docs/guides/database/database-linter)

## Kostenlose Testadresse und exakte Origin

Zielname des Workers ist `trashwatch-private-beta`. Im eigenen Cloudflare-Dashboard die vorhandene **Account-Subdomain** ablesen und den exakten Host `https://trashwatch-private-beta.<account-subdomain>.workers.dev` bestätigen. Ohne bestätigte Account-Subdomain ist keine konkrete Adresse festgelegt. Eine eigene Domain, Cloudflare Access und zusätzliche Routen sind für den geschlossenen App-Zugang entbehrlich. Der Anmeldebildschirm wird erst nach Freigabe öffentlich erreichbar, die geschützten Assets bleiben hinter der App-Sitzung.

Lokale Vorbereitung mit der bestätigten Origin, ohne Cloud-Schreibzugriff:

```sh
npm ci --prefix p0-local
node beta/hosting/prepare-hosted-e2e.mjs /pfad/zum/neuen-p38-paket \
  https://trashwatch-private-beta.ACCOUNT-SUBDOMAIN.workers.dev
node --test beta/hosting/hosted-e2e-prep.test.mjs beta/hosting/free-preflight.test.mjs beta/hosting/worker.test.mjs
```

Der Platzhalter ist vorher zu ersetzen. Der Paketbau hinterlegt nur den Beta-Ref, die Beta-API-URL und die genaue HTTPS-Origin. `workers_dev=false` und `preview_urls=false` bleiben im Paket gesetzt. Der Worker verlangt exakte Übereinstimmung mit `BETA_APP_ORIGIN`, die Edge Functions akzeptieren die konfigurierte Browser-Origin. Der Worker leitet zur Supabase-API ohne Browser-Origin weiter und übergibt das echte Sitzungstoken serverseitig. `run_worker_first=true` schützt auch direkte Assets. Die gehostete **Supabase Auth Site URL**, Worker-`BETA_APP_ORIGIN` und Edge-`BETA_APP_ORIGIN` müssen denselben HTTPS-Host ohne Pfad oder abschließenden Schrägstrich verwenden. Zusätzliche Redirect-URLs sind für diese Passwortanmeldung entbehrlich. Die tatsächliche Auth Site URL und Secret-Belegung lassen sich aus dem öffentlichen Auth-Endpunkt nicht feststellen.

## Variablen, Secrets und Testkonten

| Ziel | Namen und sicherer Umgang |
| --- | --- |
| Cloudflare Worker | `SUPABASE_URL`, `BETA_PROJECT_REF`, `BETA_APP_ORIGIN` stehen im erzeugten Paket. `SUPABASE_PUBLIC_KEY` ist der Beta-Publishable-Key. Als Worker-Binding außerhalb des Browserpakets setzen. |
| Cloudflare Worker Secrets | `SUPABASE_SERVICE_ROLE_KEY`, `LOGIN_RATE_PEPPER`, `BETA_PASSWORD_KEY`. Die aktuelle Anmeldung verwendet für den SQL-Limiter den Beta-Service-Role-JWT auch als Bearer. Einen inkompatiblen neuen Schlüsseltyp nicht ungeprüft einsetzen. Falls der erwartete Key-Typ fehlt, den Auth-Transport vor einer Freigabe prüfen. Pepper und Passwortableitung brauchen zwei unabhängige kryptografisch zufällige Schlüssel. |
| Supabase Edge Secrets | `BETA_PROJECT_REF`, `BETA_APP_ORIGIN` und `GEOAPIFY_API_KEY` im Beta-Projekt setzen. `SUPABASE_URL` und `SUPABASE_SERVICE_ROLE_KEY` sind von der Laufzeit bereitgestellte Variablen. Sie gehören nicht als eigene Werte ins Frontend. |

Die Bindings sind Anforderungen aus dem Code, keine ausgelesene Secret-Liste. Ohne Zugriff auf deren Metadaten bleibt offen, welche Werte bereits gesetzt sind. Im jeweiligen Dashboard geschützte Eingabefelder verwenden. Bei CLI-Einrichtung erst nach Freigabe den offiziellen interaktiven Secret-Eingabeweg nutzen, keine Werte in Befehlsargumenten oder Logs ausgeben. Temporäre Dateien mit Zugangsdaten vermeiden. Keine Screenshots des Schlüsselbereichs. Beim Fehlen eines Free-Kontingents oder einer Upgrade-Aufforderung pausieren.

Für A und B zwei getrennte synthetische Identitäten verwenden, etwa lokale Bezeichner unter `.test`, sofern die Admin-Oberfläche sie akzeptiert. Keine bestehenden persönlichen Adressen verwenden. Bestätigte Konten administrativ ohne Einladungsmail anlegen. Jeweils ein unabhängiges starkes Worker-Passwort wählen. Das getrennte Supabase-Passwort lokal mit `provision-password.mjs` und dem für diesen Worker eingerichteten `BETA_PASSWORD_KEY` ableiten. Die Ausgabe des Werkzeugs ist selbst ein Secret. Beide Benutzer-UUIDs in `p0_private.beta_testers` freigeben. Nur das jeweilige ursprüngliche Worker-Passwort und die synthetische Kennung über einen bereits geschützten Kanal an die benannte Person geben. Für Negativtests genügt eine Sitzung ohne Freigabeeintrag oder ein nicht provisioniertes Testkonto. Keine öffentlichen Links oder Einladungen verschicken.

## Gehostetes Testprotokoll nach Freigabe

1. **Startzustand**. Den leeren Beta-Bestand, den konkreten Git-Commit, die Free-Dashboards und die exakt übereinstimmende Origin dokumentieren. Eine Vorschau- oder Ausweichroute bleibt aus. Am neuen Host ohne Sitzung das Login sowie die Abweisung direkter App-, Asset- und API-Aufrufe prüfen.
2. **Getrennte Anmeldung**. A und B in getrennten Android-Chrome-Profilen anmelden. Eine nicht freigegebene Identität erhält keinen Zugriff. Keine Zugangsdaten oder Tokens in Protokolle übernehmen.
3. **GPS und Geoapify**. A verwendet einen abgesprochenen öffentlichen, unkritischen Punkt ohne Bezug zu einer Person. Mit bewusster Auswahl zur Adresssuche und ohne Koordinaten im Testprotokoll. Richtige Region, sinnvolle Antwort und manuelle Korrektur prüfen. B verweigert GPS, gibt einen synthetischen Fundort manuell an und kann fortfahren. Testaufrufe nacheinander durchführen. App-Tageslimit und Anbieterlimit von fünf Anfragen pro Sekunde sind verschiedene Grenzen.
4. **Fotos und Daten**. A fotografiert einen neutralen Gegenstand. B verwendet ein synthetisches JPEG mit bekanntem künstlichem EXIF-Marker. Beide speichern je genau eine Meldung und prüfen Nummer, Status und eigene Fotovorschau. Mit einem lokalen Metadatenwerkzeug das von der App tatsächlich ausgelieferte JPEG gegen das Original prüfen. Der Marker muss im ausgelieferten Bild fehlen, der Bildinhalt muss lesbar bleiben.
5. **Fremdzugriff und Abmeldung**. Mit den getrennten Benutzersitzungen belegen, dass ausschließlich die eigenen Meldungen und Fotos sichtbar sind. Den alten Cookie nach Abmeldung nur innerhalb eines flüchtigen Testprozesses für einen einzelnen erneuten Aufruf verwenden. Datei und API müssen ihn ablehnen. Die Sitzung von B muss unabhängig bleiben.
6. **Endgültige Löschung**. A und B löschen je ihre eigene Testmeldung. Die andere Meldung muss bis zu deren Löschung erhalten bleiben. Nach Abschluss Meldungs- und Bildzeilen sowie Storage-Objekte im Beta-Projekt gegen den Ausgangsstand abgleichen. Das löschbezogene Protokoll erfasst nur Ergebnis und Zeit, keine Pfade, Tokens oder personenbezogenen Angaben. Anbieter-Backups und bereits kopierte Inhalte sind kein Bestandteil der Live-Löschung.
7. **Abnahme und Kosten**. Die Android-Prüfpunkte aus [P3.6](P36_ANDROID.md) ergänzen. Cloudflare-CPU-Verbrauch, Anfragen, Geoapify-Credits und Supabase-Egress in den Free-Dashboards prüfen. Bei Schutzfehlern, unerwarteten Kostenhinweisen oder 70 Prozent eines Free-Kontingents pausieren. Die App besitzt keine kontoweite Kostensperre. Der bisherige lokale Worker-Test bestätigt keine gehosteten 10 ms CPU je Anfrage.

**Vor einer Veröffentlichung offen:** exakten Cloudflare-Host durch den Inhaber bestätigen, Free-Tarife und Quoten prüfen, die oben aufgeführten Bindings und die Auth Site URL in den richtigen Konten setzen, zwei synthetische Testkonten administrativ provisionieren und die **ausdrückliche Veröffentlichungsfreigabe** erteilen. In P3.8 wurden keine gehosteten Einstellungen geändert, keine Nutzer angelegt und keine Einladungen versendet.

TrashWatch verfolgt Müll – keine Menschen.

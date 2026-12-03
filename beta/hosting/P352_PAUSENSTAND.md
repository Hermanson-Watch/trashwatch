# P3.5.2 – Wiederaufnahme / Pausenstand (03.12.2026)

**STOPP auf Wunsch des Nutzers. Kein Deployment.** Keine Cloud-Ressourcen erstellt, keine Produktionsdatenbank geändert, main nicht bearbeitet. Alle Änderungen nur Branch `trashwatch-p3.5.2-auth`.

## Ausgangspunkt
Der ursprünglich verlinkte Lauf https://github.com/Hermanson-Watch/trashwatch/actions/runs/47087212311 zum Commit `c9aec111059c87567c552e8cebb240b5dc9db09f` war SUCCESS, **5/5 simulierte Worker-Tests**, noch kein Live-E2E. Die Logs wurden gelesen.

## Sicherheitsverbesserungen seitdem
- Worker `beta/hosting/worker.mjs`: JWT-Alter max. 15 Minuten, gültige session_id, Supabase getUser + RPC bei jedem Asset/Session-Aufruf, Login per IP und per Konto gedrosselt; HMAC Fingerprints über geheimes `LOGIN_RATE_PEPPER` und `beta_consume_login` RPC (Service-Rolle nur als Worker-Secret). Kein Git-Secret; Worker reagiert fail-closed bei Fehlern.
- `beta/access.sql`: `p0_private.beta_revoked_sessions`, `auth.sessions`-Prüfung, JWT `iat`-Prüfung und RPC `beta_revoke_current_session`; P0-RLS wird auf aktuell erlaubte Sessions eingeschränkt. Produktionsschema nicht angefasst.
- `beta/build.mjs`: Auth-Edge-Handler übergibt `session_id` und `iat` an `beta_service_check`.
- Tests `beta/hosting/worker.test.mjs`, `beta/security.test.mjs`, `beta/integration.test.mjs` erweitert um Tokenablauf, Sperre und E2E-Revokation.
- CI `.github/workflows/trashwatch-beta-e2e.yml` auf Branch erweitert (isolierter GitHub Docker/Supabase-Teststack), `.github/workflows/p352-worker.yml` für Worker.

## Exakt letzter Commit
`7f36f3063d40132bcb154fc9665e8b94d2a1d0f9` (SQL-Funktionsdelimiter korrigiert).
Link: https://github.com/Hermanson-Watch/trashwatch/tree/trashwatch-p3.5.2-auth

## Läufe zum letzten Commit
- Worker https://github.com/Hermanson-Watch/trashwatch/actions/runs/47089354627 – **SUCCESS** (am Pausenpunkt über Jobstatus bestätigt).
- Beta-E2E https://github.com/Hermanson-Watch/trashwatch/actions/runs/47089354570 – zuletzt **IN_PROGRESS**; endgültige Resultate und Logs bei Wiederaufnahme abfragen.
- Frühere E2E-Läufe 47089176528, 47089274626 **FAILED** aufgrund Testfixture-Fehler (zuerst JWT-Dollar-Quotes im Test, danach SQL-Dollar-Quotes in access.sql), die im aktuellen Commit korrigiert sind; die isolierte Supabase-Stufe wurde damals noch nicht ausgeführt.

## Wichtig bei Wiederaufnahme
1. Aktuellen Stand und Logs der beiden letzten GitHub-Actions-Läufe abfragen, ggf. Fehler beheben, neue CI ausführen.
2. **Bekannte offene technische Risiken**: `beta/browser-connection.js` nutzt `setSession({access_token,refresh_token:"disabled"})` im Hosted-Pfad, was Supabase-SDK möglicherweise ablehnt; `/_auth/session` gibt den JWT im JSON an JS, sodass HttpOnly-Cookie allein keine vollständige Token-Abschottung bietet. Browser-E2E noch ausstehend.
3. `beta/security.test.mjs` enthält Fixture `auth.sessions` und `auth.jwt()`; SQL/RLS inklusive Abmeldung testen.
4. Supabase Free-Beta-Projekt und Geoapify-Verbrauch noch nicht kontobestätigt; Cloudflare-Free schon aktiv, Zero Trust ausgeschlossen, Zahlungsmittel verboten.
5. Cloudflare Runtime CPU (Free) und verschärfte Login-Limiter mit echter Hosted-Konfiguration **nicht getestet**. Das Projekt ist **nicht bereit für Deployment**.
6. Fehlende Tests klar von erfolgreichen unterscheiden. Main/Produktion unverändert, 0 Euro, keine Secrets, keine Veröffentlichung.

Bitte erst auf Aufforderung des Nutzers weiterarbeiten.
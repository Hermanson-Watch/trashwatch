# Produktive Edge Function `reverse-geocode` prüfen

## Belege aus dem Projekt

Der Browser sendet nach einem Klick Koordinaten und das Zugriffstoken der Gastsitzung. Die versionierte Funktion ist ein lokaler Ersatz mit synthetischer Adresse. Das P1-Testprofil ruft den beschriebenen Limiter mit der ID der verifizierten Gastsitzung auf. Der Code der produktiv eingesetzten Funktion und die genaue Rückgabesemantik des produktiven Limiters liegen im Repository nicht vor. [Browsercode](../index.html) · [Lokales P1-Profil](../p1-local/prepare.sh)

## Was eine berechtigte Person bereitstellen kann

- Die genaue Revision oder Versionskennung der aktuell eingesetzten Funktion und die Einstellung zur JWT-Prüfung am Gateway.
- Eine geschwärzte Kopie des Funktionscodes einschließlich relevanter importierter Hilfsfunktionen oder einen technischen Ablauf mit denselben Informationen.
- Die SQL-Definition von `consume_geocode_limit(uuid)` einschließlich Rückgabewert, Fehlern und Zählerlogik. Die bereits gemeldeten EXECUTE-Rechte dienen als Referenz.
- Die Namen des Anbieters und der weitergegebenen Felder sowie Angaben zu Protokollierung, Aufbewahrung und etwaigen weiteren Aufrufpfaden. Keine Zugangsdaten, JWTs, Koordinaten aus echten Meldungen oder vollständigen Anbieter-URLs mit Query-Parametern teilen.

## Prüfreihenfolge und Abnahmekriterien

| Schritt | Abnahmekriterium |
|---|---|
| 1. Sitzung verifizieren | Die Funktion verifiziert eine gültige Gastsitzung vor jedem Anbieteraufruf. Die Benutzer-ID stammt aus dieser Sitzungsprüfung. Eine ID aus dem Request-Body hat keine Wirkung. |
| 2. Koordinaten validieren | Breiten- und Längengrad liegen als endliche Zahlen im erlaubten Bereich vor. Unzulässige Anfragen führen zu keinem Anbieteraufruf. |
| 3. Budget atomar prüfen | Der Server ruft `consume_geocode_limit` mit der verifizierten Gast-ID auf. Der produktive SQL-Code setzt die gemeldeten Grenzen von 10 Abfragen pro Gast und UTC-Stunde sowie 500 global pro UTC-Tag auch bei konkurrierenden Anfragen durch. |
| 4. Ablehnungen und Ausfälle behandeln | Abgelehnte Limits, RPC-Fehler, Zeitüberschreitungen und unerwartete Rückgaben führen zu keinem Anbieteraufruf. Die App kann weiterhin eine Adresse manuell annehmen. |
| 5. Datenübermittlung begrenzen | Zum Anbieter gehen nur die erforderlichen Felder der angeforderten Adresssuche. Gastsitzung, Fotos und Meldungstexte bleiben im Projekt. Anwendungslogs enthalten keine präzisen Koordinaten, Tokens oder Anbieter-URLs mit Zugangsdaten. |

Die Prüfung des Codes kann lesend erfolgen. Für die Laufzeitabnahme den Anbieter in einer isolierten Umgebung durch eine lokale Antwort ersetzen und Aufrufzahlen beobachten. Testfälle sind eine gültige Gastsitzung, fehlende und abgelaufene Sitzung, mitgesendete fremde Nutzer-ID, ungültige Koordinaten, erschöpftes Gast- und Gesamtkontingent, parallele Anfragen am Limit sowie Ausfall des Limiters. Der Anbieter wird in den abgewiesenen Fällen überhaupt nicht aufgerufen. Die lokale Abnahme benötigt keinen externen Dienst und verbraucht kein produktives Kontingent.

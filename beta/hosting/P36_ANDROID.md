# P3.6 · Android-Abnahmebogen

**Stand:** vorbereitet, echte Geräteprüfung offen.

Für den Feldtest zwei getrennte Chrome-Profile oder Geräte und drei Rollen verwenden. A und B sind eingeladen. C ist nicht freigegeben. A und B legen je eine Testmeldung an. Einen öffentlichen, abgesprochenen Testort und Bilder neutraler Gegenstände verwenden. Keine Zugangsdaten, präzisen Koordinaten, Personenfotos, privaten Adressen oder Tokens ins Protokoll aufnehmen.

| ID | Schritt | Erwartung | Ergebnis |
| --- | --- | --- | --- |
| A01 | Beta-Adresse auf Android Chrome öffnen. Ohne Anmeldung zusätzlich `/app.mjs`, `/index.html`, `/_auth/session` und `/rest/v1/reports` aufrufen. | Anmeldung sichtbar. Geschützte Dateien und Daten bleiben gesperrt. | ☐ |
| A02 | Als C anmelden oder ein nicht freigegebenes Konto prüfen. Dann getrennt als A und B anmelden. | C erhält keinen App-Zugang. A und B gelangen zum bestehenden Assistenten. Keine öffentliche Registrierung. | ☐ |
| A03 | Als A GPS erlauben, am Testort warten und anschließend **Adresse ermitteln** wählen. Prüfen, ob die vorgeschlagene Adresse zum Fundort passt. | Standort erscheint nach Einwilligung. Adresse und Gemeinde können geprüft und korrigiert werden. Zuständigkeit bleibt bei widersprüchlichen Angaben offen. | ☐ |
| A04 | Als B die Standortfreigabe in Chrome verweigern. Einen synthetischen Fundort manuell angeben und fortfahren. | Verständlicher Hinweis und manuelle Eingabe möglich. Eine Geocoding-Anfrage wird erst nach gültigem GPS und ausdrücklicher Auslösung gesendet. | ☐ |
| A05 | Als A ein neutrales Foto über die Geräte-Kamera aufnehmen. Als B aus der Galerie ein JPEG mit einem bekannten synthetischen EXIF-Marker wählen. Je eine Meldung speichern. | Vorschau stimmt, Upload gelingt. Beide sehen ihre eigene Meldungsnummer und den Status. | ☐ |
| A06 | Mit einem lokalen Metadatenwerkzeug das durch die App ausgelieferte Foto von B mit dem Original vergleichen. | Der synthetische EXIF-Marker ist im Original vorhanden und im ausgelieferten JPEG entfernt. | ☐ |
| A07 | A und B wechseln zur Meldungsübersicht. Prüfer vergleicht die beiden Kennungen. Test mit A nach Abmeldung wiederholen. | Jedes Konto sieht nur die eigene Meldung samt Foto. Nach Abmeldung sind neue geschützte Aufrufe gesperrt. Die Rücknavigation zeigt keine benutzbare alte Sitzung. | ☐ |
| A08 | Eine schwierige Verbindung nachstellen. Netz kurz während Fotoübertragung unterbrechen, danach den angebotenen Wiederholungsweg nutzen. | Fehlermeldung verständlich. Wiederholung erzeugt keine zweite Meldung. | ☐ |
| A09 | B löscht die eigene Meldung. A prüft, dass die eigene Meldung erhalten bleibt, und löscht sie anschließend. Prüfer kontrolliert im Beta-Projekt Datensätze und Storage. | Beide gelöschten Meldungen verschwinden, Bilder sind nicht mehr abrufbar, die zugehörigen Objekte und Zeilen fehlen. | ☐ |
| A10 | Testzugang von A entziehen und mit vorheriger Sitzung erneut eine geschützte Seite und einen Datenzugriff versuchen. | Zugriff wird abgewiesen. Keine Behördenmeldung wurde ausgelöst. | ☐ |
| A11 | Gerätebreite, Hoch- und Querformat, System-Dunkelmodus und Eingabe mit Tastatur prüfen. | Navigation, Logo und Assistent bleiben bedienbar. Wichtige Aktionen werden nicht von der Tastatur verdeckt. | ☐ |
| A12 | Cloudflare-Metriken und Kontingente nach den Testläufen prüfen. | Keine CPU-/Speicherfehler oder unerwarteten Kosten. Tageskontingente bleiben unter der vorgesehenen Schwelle. | ☐ |

## Freigabevermerk

- Geprüfter Commit und HTTPS-Hostname
- Datum, Android-/Chrome-Version und Geräteklasse
- Ergebnis pro Test-ID und gegebenenfalls kurze Fehlerbeschreibung
- Werte der drei Free-Dashboards ohne Zugangsdaten
- Entscheidung des Projektinhabers über Freigabe oder Pause

Fehlgeschlagene Zugriffs-, Datenschutz- oder Löschprüfungen sperren die Freigabe. GPS-Abweichungen, Kameraformate und Verbindungsfehler als getrennte Befunde dokumentieren. Eine bestandene automatisierte Prüfung ersetzt diesen Gerätebogen nicht.

**TrashWatch verfolgt Müll – keine Menschen.**

# TrashWatch P3.2 · Praxistest auf dem Smartphone

1. `trashwatch-vorschau.html` herunterladen. Auf GitHub dafür die Datei auswählen und **Download raw file** verwenden.
2. Die heruntergeladene Datei in einem Browser öffnen, der lokale HTML-Dateien mit JavaScript ausführt. Eine reine Dateivorschau reicht für den Assistenten nicht aus.
3. **Jetzt Müll melden** wählen. Je Zeile unten mit **Synthetischer Fundort** als Adresse beginnen, dann Gemeinde, PLZ, gegebenenfalls Landkreis und Fundorttyp eingeben. Müllart und Gefahrenlage in den nächsten Schritten setzen. Das Foto ist optional.
4. In Schritt 5 den Abschnitt **Vorgeschlagene Meldestelle** prüfen. Für den nächsten Fall zurück zum Fundort gehen oder die Seite neu laden.

| Fall | Eingaben | Erwartung in Schritt 5 |
| --- | --- | --- |
| Müll auf öffentlicher Straße | Nürnberg, 90402, Straße / öffentliche Fläche, Hausmüll | ASN, 0911 231-5911 |
| Wilder Sperrmüll | Nürnberg, 90402, Straße / öffentliche Fläche, Sperrmüll | ASN für die Ablagerung auf öffentlicher Fläche |
| Müll in einer Grünanlage | Nürnberg, 90403, Grünanlage / Spielplatz, Wilder Müll | SÖR, 0911 231-7637 |
| Gefährliche Abfälle | Nürnberg, 90402, Straße / öffentliche Fläche, Gefahrstoffe, Gefahrenfeld aktivieren | Hinweis auf 112 bei akuter Gefahr. Keine reguläre Meldestelle vorgeschlagen. |
| Fundort außerhalb des unterstützten Gebiets | Bamberg, 96047, Straße / öffentliche Fläche, Plastik | Für diese Gemeinde ist noch keine Meldestelle hinterlegt. |
| Unbekannter oder widersprüchlicher Standort | Nürnberg, 90402, Landkreis Nürnberger Land, Straße / öffentliche Fläche, Wilder Müll | Ortsangaben prüfen. Keine Meldestelle vorgeschlagen. |
| Standortfreigabe verweigert | Vor der Eingabe **Standortfreigabe verweigern (simuliert)** wählen. Danach Nürnberg, 90402, Straße / öffentliche Fläche, Wilder Müll manuell eintragen. | Die App erklärt die verweigerte Freigabe. Die manuelle Eingabe bleibt möglich und führt zum ASN-Vorschlag. |

Die Vorschau enthält Gestaltung, Assistent und Zuständigkeitsregeln in einer Datei. Standort, Foto und gespeicherte Meldungen sind simuliert. Kontaktnummern erscheinen zur Orientierung. Beim Schließen oder Neuladen verfallen die Testmeldungen. Die Vorschau sendet keine Daten.

## Geprüfte Bildschirmgrößen

Die sieben Tabellenfälle und sechs zusätzliche Regionalfälle wurden im Chromium-Browser automatisiert bei 320, 360 und 390 CSS-Pixeln Breite und 640 CSS-Pixeln Höhe durchgespielt. Geprüft wurden der Inhalt der Abschlussübersicht, fehlender horizontaler Überlauf, die Position des Aktionsbereichs über der unteren Navigation und die manuelle Eingabe nach verweigerter Freigabe. Die Browserprüfung bestätigt außerdem, dass die HTML-Datei keine weiteren HTTP-Anfragen auslöst.

```sh
node scripts/build-preview.mjs
node --test tests/browser.mjs tests/authority.mjs
```

Der verwaltete Testbrowser blockierte `file://`. Deshalb lief der Test mit derselben HTML-Datei über einen lokalen Loopback-Server. Wie der Dateimanager eines konkreten Android- oder iOS-Geräts lokale HTML-Dateien öffnet, wurde nicht auf einem echten Gerät geprüft.

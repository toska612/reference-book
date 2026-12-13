# Prüfprotokoll vom 13. Dezember 2026

Quellstand der Anwendung [ea65871](https://github.com/toska612/reference-book/commit/ea65871ac00377020bdf66914e70d2d2263f4d68) · [Anforderungsmatrix](MATRIX.md) · [Start und Installation](../README.md)

## Ausgeführte Prüfungen

- Arbeitsumgebung mit Linux x86_64, Node 24.22.3, npm 11.19.1, Chromium 156, JDK 21.0.13.1, Gradle 8.13 und Android SDK 36. Kein angeschlossenes Tablet, kein beschleunigter Android-Emulator. Die macOS-Prüfungen in GitHub Actions sind getrennt ausgewiesen.
- `npm run check` und `npm run build` erfolgreich. Vite weist auf zwei große JavaScript-Dateien hin. Die Berichterstellung und ZIP-Verarbeitung werden bei Bedarf geladen. `npm audit` und `npm audit --omit=dev` meldeten bei der Prüfung keine bekannten Schwachstellen.
- `npm test` mit 12 bestandenen Tests. Reale PDF-Datei und Positionen, simulierte IndexedDB für die Datenlogik, Offline-Zustände und Abgleich mit Testgegenstelle. `npm run e2e` beziehungsweise nach dem Build `npx playwright test` mit 11 bestandenen Bedienabläufen im Browser und echter IndexedDB. [Testfälle](../tests/e2e/app.spec.ts)
- [Zwei-Profile-Test](../checks/drive-profiles.cjs) gegen den gebauten lokalen Leser bestanden. Zwei Offline-Bearbeitungen desselben Blatts, Konfliktauswahl, Übernahme von Stand B in Profil A, genau eine Übertragung des Originals. Google-Autorisierung und Drive-HTTP-Antworten waren simuliert.
- Zusätzliche Sichtprüfung der Bibliothek, Lese- und Schreibansicht, Werkzeugleiste, Tabletansichten und Druckvorschau. In einem weiteren Durchlauf einen Sticker umbenannt, im Blatt platziert und den gespeicherten Markdown-Inhalt kontrolliert.
- Desktop-Paket mit Electron 45.7.0 unter Linux geöffnet. Der paketierte Test lädt einen Scan über `buch://app`, führt die lokale OCR aus und öffnet ein gespeichertes Blatt nach Neuladen wieder. Die plattformspezifischen Dialoge und OAuth wurden dabei nicht aufgerufen.
- Android-APK lokal mit `assembleDebug` gebaut und mit `apksigner verify --verbose --print-certs` geprüft. Deutsche und englische Sprachdaten sind enthalten. Das Android-Modul enthält keine separaten Java-Unit-Tests. Der Gradle-Hinweis auf veraltete Funktionen betrifft den späteren Wechsel auf Gradle 9.

## Installationsdateien im geprüften Lauf

Beide Jobs waren erfolgreich. Auf dem [Intel-Mac mit macOS 15.8.3](https://github.com/toska612/reference-book/actions/runs/49135849486/job/151149305592) wurden die Swift-Druckhilfe für beide Prozessoren kompiliert und beide App-Pakete ad hoc signiert. `codesign --verify --deep --strict` und `hdiutil verify` waren für beide Varianten erfolgreich. Der Test der gepackten Intel-App hat die lokale OCR und das erneute Öffnen eines beschriebenen Blatts bestätigt. Die ARM64-App wurde auf diesem Intel-Rechner nicht ausgeführt. Die Geräteabnahme bleibt offen. Der [Android-Job](https://github.com/toska612/reference-book/actions/runs/49135849486/job/151149305809) hat die APK gebaut sowie alle 12 Daten- und 11 Browsertests bestätigt.

Im [GitHub-Lauf 49135849486](https://github.com/toska612/reference-book/actions/runs/49135849486) wurden die folgenden ZIP-Dateien abgelegt. Für den Download bei GitHub anmelden. Aufbewahrung bis 20. Dezember 2026 laut GitHub, anschließend über **Buch-App bauen → Run workflow** oder die [lokalen Buildbefehle](../README.md#installation-und-start) neu erstellen.

| Paket | SHA-256 des heruntergeladenen ZIP laut GitHub |
| --- | --- |
| [Mac mit Apple-Chip](https://github.com/toska612/reference-book/actions/runs/49135849486/artifacts/16684749849) | `a3d797700602be970b4f902e50837f3ea03ff81af912629821c51ca0e252748d` |
| [Mac mit Intel-Prozessor](https://github.com/toska612/reference-book/actions/runs/49135849486/artifacts/16684924055) | `2e29157760e545fb376cf73f91664db3c812a0b18d93f04527dcfcc8a9dc904e` |
| [Android-Tablet](https://github.com/toska612/reference-book/actions/runs/49135849486/artifacts/16684599190) | `4f4d494e1ac5f34fb4f3bc5a23881228cb2ddf8e7d995c0771df9a89553829cd` |

Die Android-Datei wurde nach dem Upload erneut abgerufen. Der ZIP-Prüfwert und die APK-Signatur (v2) sind gültig. 232 Dateien im Ordner `assets` stimmten byteweise mit dem lokalen Build überein. Für die Android-OAuth-Konfiguration dieser einen APK lautet der SHA-1-Fingerabdruck des Testzertifikats `F9:A9:F7:04:86:31:CA:23:81:BB:D1:7D:CB:FA:80:C1:9D:05:65:FB`. Für andere Builds die Signatur erneut prüfen.

## 13 Szenarien

| Nr. | Prüfschritt und Beobachtung | Reichweite |
| --- | --- | --- |
| 1 | Eine 240-seitige Text-PDF mit Gliederung und ein 240-seitiger Bildscan mit vorbereiteter Textebene wurden importiert. Am Buchende blieb die Zahl sichtbarer bzw. vorgeladener Seitenflächen beim Texttest unter zwölf. Der Scan öffnete sich auf der letzten Seite in einem zweiten Profil. | Zwei Browserprofile. Echte Geräte und ein langes Original fehlen. |
| 2 | Einzel-, Doppel-, Titel- und Rasteransicht durchlaufen. PDF-Seite 5 blieb erhalten. Transformation und Rücktransformation bei vier Drehwinkeln, Beschnitt und drei Skalierungen verglichen. | Gemeinsames Modell und Chromium. |
| 3 | Die drei Bildseiten von `Scan.pdf` lokal mit Tesseract erkannt. „Blumen“ gesucht, Treffer aufgerufen, OCR-Text ausgewählt und Markierung in der Datenbank geprüft. | Echte OCR auf synthetischen Bildern. |
| 4 | Gedrucktes Verzeichnis auf Seite 1 erkannt, Titel korrigiert, Unterkapitel angelegt und eingerückt. PDF-Gliederung und römische Seitenzählung zusätzlich geprüft. | Bei den Punktreihen traten Erkennungsfehler auf. Titel und Ziele kontrollieren. |
| 5 | Sammlung aus Seite 2, 5 und 7 gespeichert, darin Seite 5 geöffnet und mit dem Stiftwerkzeug annotiert. | Browser mit gespeicherten Änderungen. |
| 6 | Zur Originalseite zurückgekehrt, Layout, Drehung, Beschnitt und Zoom geändert. Nach Neuladen stimmten Daten und Seite überein, die Zeichenebene hatte sichtbaren Inhalt. | Datenvergleich, Koordinatenrechnung und gerenderte Ebene. |
| 7 | Blatt beschrieben und geschlossen. Danach war der Editor verborgen und der Text gespeichert. Im Bericht blieb die ursprüngliche Seitenzuordnung erhalten. | Browser und paketierter Desktop-Lesekern. |
| 8 | Transparentes PNG importiert, proportional an einer Ecke vergrößert, verschoben, um 15° gedreht, rückgängig gemacht und wiederholt. In einem zweiten Tablet-Profil das Motiv nach ZIP-Übertragung wiederverwendet. | Reale Bilddatei und Profilwechsel. Übertragung per Drive und Stiftgriffe am Gerät offen. |
| 9 | Unabhängige Notizen zusammengeführt, zwei Fassungen derselben Notiz behalten, Löschung gegen Änderung abgeglichen. Fehler vor Bestätigung, Upload-Status 308, blockweisen Download nach Neustart und volles Konto simuliert. | Simulierte HTTP-Antworten und Gegenstelle. Echte Anmeldung und Netzwechsel offen. |
| 10 | Alle Notizen ohne Originalseiten als PDF erzeugt und erneut mit PDF.js eingelesen. Im Bericht wurde auch der Wortlaut „Blumenwiese“ einer Markierung gefunden. | PDF-Export geprüft. Physischer Druck offen. |
| 11 | Dieselbe Notizauswahl mit Buchseite exportiert. Bei mehreren Notizen zu einer Seite wurde exakt eine zusätzliche Buchseite eingefügt und einmal beschriftet. | Seitenzahl und PDF-Text verglichen. |
| 12 | Eine ausklappbare Karte mit 112 wiederholten Textzeilen umgebrochen. Die letzte Zeichenfolge und der Inhalt eines geschlossenen Blatts waren in der mehrseitigen PDF lesbar. | Tatsächlich erzeugte PDF statt Bildschirmaufnahme. |
| 13 | ZIP exportiert, in neuem Browserprofil wiederhergestellt, Blatt erneut geöffnet, geändert und den neuen Stand ausgelesen. Beschädigtes Archiv separat abgewiesen. | Frisches lokales Profil. Wiederherstellung zwischen nativen Plattformen offen. |

## Nachweisgrenzen und nächste Geräteschritte

Die Dateien aus [samples.mjs](../scripts/samples.mjs) enthalten erfundene botanische Beispiele. `Text.pdf` umfasst acht Seiten, darunter eine einfache Tabelle und eingebettete Kommentare. `LangScan.pdf` bildet einen bereits erkannten Scan mit unsichtbarer Textschicht nach. Nur `Scan.pdf` besteht ausschließlich aus Bildseiten. „VSV VAk“ wurde nicht bereitgestellt. Aussagen über die OCR-Qualität oder Geschwindigkeit bei diesem Buch sind daher noch nicht möglich.

1. **Mac** · Architektur und macOS-Version notieren, passendes Paket installieren oder lokal bauen. Nach echtem Beenden erneut öffnen. Trackpad, Textauswahl, Tastaturkürzel, Dateiauswahl, Teilen, Stimmen und Vollbild prüfen.
2. **Tablet** · Modell, Android-, WebView- und Stiftversion notieren. APK installieren. Dieselbe Datei hoch und quer öffnen. Finger, Stift, Handballen, Druckwerte, gleichzeitige Eingaben, Bildschirmtastatur, Hintergrundwechsel und Neustart überprüfen. Die automatisierten Tabletgrößen 820 × 1180 und 1180 × 820 verwenden synthetische Zeigerereignisse.
3. **Konto** · [Google-Zugang einrichten](GOOGLE.md). Dasselbe Konto verwenden. Zuerst ein Testbuch, einen Sticker und eine Sammlung abgleichen. Je Gerät offline eine neue Notiz und eine konkurrierende Änderung an derselben Karte erzeugen. Netz wieder einschalten, auf beiden Geräten abgleichen, Konflikt bewusst lösen und erneut öffnen. Bei großer Übertragung Netz kurz trennen und die Vollständigkeit kontrollieren.
4. **Druck und Sicherung** · Vorschau, gespeicherte PDF und Systemdruck mit langen Texten, Handschrift und geschlossenen Blättern vergleichen. Farbe, Ränder und Seitenbereiche prüfen. ZIP von einem Gerät auf einem frischen zweiten Profil öffnen und weiterarbeiten.
5. **Privater Praxistest** · „VSV VAk“ lokal importieren und Lesbarkeit, Seitennummerierung, Handschriftversatz, Speicherbedarf und OCR an typischen Seiten prüfen. Keine persönliche PDF, OAuth-Daten, Notizarchive oder privaten Screenshots in das öffentliche Repository aufnehmen.

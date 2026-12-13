# +°ღ wiktoria¹⁷★ · Prüfung der Version 0.2.0

13. Dezember 2026 · [App-Code c10b28c](https://github.com/toska612/reference-book/commit/c10b28c9332ae2550d9d18897539a9e835cc7f06) · [Prüfstand f1b8c99](https://github.com/toska612/reference-book/commit/f1b8c99c0b60b753d8f5fbb23806e5264460771d) · [Anforderungsmatrix](MATRIX.md) · [Start und Installation](../README.md)

## Ausgeführte Prüfungen

- `npm run check`, `npm test` mit **16 von 16** Tests und `npm run build` waren erfolgreich. Vite weist auf zwei große JavaScript-Dateien hin. `npm audit` und `npm audit --omit=dev` meldeten keine bekannten Schwachstellen.
- `npx playwright test` prüft [11 bestehende](../tests/e2e/app.spec.ts) und [8 zusätzliche Abläufe](../tests/e2e/updates.spec.ts) mit echter IndexedDB und erzeugten Test-PDFs. Unter Linux mit Chromium 156 bestanden **19 von 19** Tests. Im [ersten Windows-Lauf](https://github.com/toska612/reference-book/actions/runs/49176303572/job/151278511185) lieferte die Zwischenablage den Windows-Zeilenumbruch CRLF. Der Test vergleicht nun nach Vereinheitlichung der Zeilenumbrüche weiterhin alle Zeilen, Tabulatoren und Zellen. Im [Wiederholungslauf unter Windows Server 2025](https://github.com/toska612/reference-book/actions/runs/49176763094/job/151279958979) bestanden **19 von 19** Tests.
- Beim [Versionswechsel](../checks/profile-upgrade.cjs) legte der frühere [Build 0.1](https://github.com/toska612/reference-book/commit/05c4281bdd3ae35abffebfc5944284634b84945a) Daten in einem frischen Chromium-Profil an. Nach Beenden des Browsers öffnete 0.2 unter derselben Adresse die Sammlung, das Lesezeichen, die Randnotiz und das Blatt. SHA-256 der Original-PDF, Gerätekennung, alle acht Datensätze mit Versionen und ihre acht ausstehenden Übertragungen waren identisch. Enthalten waren auch die alte Textmarkierung, der importierte Sticker und seine Platzierung. Die variable Leseposition ist vom Gleichheitsvergleich ausgenommen.
- Der [Zwei-Profile-Test](../checks/drive-profiles.cjs) bestätigte zwei Offline-Bearbeitungen desselben Blatts, Konfliktauswahl, Übernahme von Stand B in Profil A und genau eine Übertragung des Originals. Google-Autorisierung und Drive-HTTP-Antworten waren simuliert. Die [Datenprüfungen](../tests/unit/flows.test.ts) umfassen auch Übertragung der Markerwerte, vollständigen Kommentartext und Löschungen.
- Ein weiterer Wechsel von 0.1.0 auf 0.2.0 mit beiden gepackten Electron-Versionen unter Linux nutzte ein isoliertes Benutzerverzeichnis ohne explizite Profilvorgabe. Beide Versionen verwendeten denselben Standardpfad für `userData` und `sessionData`. Die neue App öffnete Buch, Lesezeichen und Blatt aus der alten Version. Sie öffnete außerdem einen Scan über `buch://app`, führte die lokale OCR aus und lud das gespeicherte Blatt erneut.
- Die lokale Debug-APK wurde mit JDK 21, Gradle 8.13 und Android SDK 36 gebaut. `apksigner` bestätigte die Signatur. `aapt` bestätigte Anzeigename, Version und unveränderte Kennung. Kein physisches Tablet oder beschleunigter Android-Emulator war angeschlossen.

## Neue Bedienabläufe

| Bereich | Geprüftes Ergebnis |
| --- | --- |
| [Marker](Marker.png) und [Textauswahl](Textauswahl.png) | Zwei Farben und 30 bzw. 35 Prozent Deckkraft blieben beim Wiederöffnen erhalten. Der letzte Farbton blieb ausgewählt. Umfärben auf Mint und eine eigene Farbe sowie Löschen ließen die andere Markierung unverändert. Farbe, Deckkraft und Text wurden im PDF-Bericht, im Markdown und im wiederhergestellten ZIP geprüft. Ein zusätzlicher Maustest bestätigte den Wechsel auf Hellblau mit 50 Prozent und das erneute Öffnen mit dieser Einstellung. |
| [Randkarte](Randkommentar.png) und [Tablet](Randkarte-Tablet.png) | Anker außerhalb der Seite, mindestens 44 × 44 Pixel, Zoom, Drehung, Beschnitt, Wechsel der Seite und Ansicht, gebündelte Symbole, sofortiges Schließen und erneutes Öffnen. Auch das Ende einer langen Notiz war nach dem Neustart in Suche und Bericht lesbar. PDF-Randanmerkung und Markdown enthielten den vollständigen Text. |
| [Lesezeichen](Lesezeichen.png) | Hinzufügen, Abbrechen, Auswahl unter mehreren Einträgen, Listenaktion, Tastatur mit und ohne Texteingabe sowie ein Wechsel zur rechten Buchseite. Die aktive Sammlung blieb erhalten. |
| Radierer | Antippen und Ziehen auf Buchseiten und in gedrehter Doppelseite mit Sammlung. Auswahl und Löschen, Rückgängig und Wiederholen, unberührte Originalseite und identische Änderungen in beiden Ansichten. [Einzeltests](../tests/unit/interaction.test.ts) prüfen überlappende Striche und Marker sowie ausgesparte Sticker und Kommentare. |
| [Anzeigename](Bibliothek.png) | Unicode-Zeichen, kursive Schrift mit Gewicht 700 und hochgestellte 17 in der App, Seitentitel und Über-Ansicht. Der gesonderte Importknopf behält den Buchtitel „VSV VAk“. |
| [Scan](Scananzeige.png) | OCR, Auswahl und Markierung, geänderte Helligkeit und Kontrast, dunkle Ansicht, Wiederöffnen und Rücksetzen ohne Änderung am Kommentar. [Mögliche spätere Scanaufbereitung](TECHNIK.md#spätere-scanaufbereitung) und [offener Figma-Abgleich](TECHNIK.md#gestaltung-und-anpassung) sind dokumentiert. |

## Installationsdateien im geprüften Lauf

Alle drei Jobs waren erfolgreich. Auf dem [Intel-Mac mit macOS 15.8.3](https://github.com/toska612/reference-book/actions/runs/49176763094/job/151279958580) wurden die Swift-Druckhilfe für beide Prozessoren kompiliert und beide App-Pakete ad hoc signiert. `codesign --verify --deep --strict` und `hdiutil verify` waren für beide Varianten erfolgreich. Der [Test der gepackten Intel-App](../scripts/test-desktop.mjs) bestätigte den Anzeigenamen, das Öffnen des Testprofils, lokale OCR und das Wiederöffnen eines beschriebenen Blatts. Das Paket für Apple-Chips wurde auf diesem Intel-Rechner nicht ausgeführt. Beide Mac-Pakete haben keine Apple-Notarisierung.

Der [Android-Job](https://github.com/toska612/reference-book/actions/runs/49176763094/job/151279958907) baute die APK und bestätigte 16 Daten- und 19 Browserprüfungen unter Ubuntu. Die [Windows-Prüfung](https://github.com/toska612/reference-book/actions/runs/49176763094/job/151279958979) nutzte Chromium unter Windows Server 2025.

Die drei ZIP-Dateien liegen im [GitHub-Lauf 49176763094](https://github.com/toska612/reference-book/actions/runs/49176763094). Zum Herunterladen bei GitHub anmelden. Aufbewahrung bis 20. Dezember 2026 laut GitHub. Anschließend über **+°ღ wiktoria¹⁷★ bauen → Run workflow** oder die [lokalen Buildbefehle](../README.md#installation-und-start) neu erstellen.

| Paket | SHA-256 des ZIP-Archivs laut GitHub |
| --- | --- |
| [Mac mit Apple-Chip](https://github.com/toska612/reference-book/actions/runs/49176763094/artifacts/16701878238) | `9ce20e048d50df8461bb8dece0d389a08a617d297e9a6e87777ed78af951d1ee` |
| [Mac mit Intel-Prozessor](https://github.com/toska612/reference-book/actions/runs/49176763094/artifacts/16701659111) | `8327286a0acb03336757f1961e824189efae768b26471bf8da31bc4d382d6683` |
| [Android-Tablet](https://github.com/toska612/reference-book/actions/runs/49176763094/artifacts/16702427328) | `750cfc311f1957e6e5c3e6fa0610a07d6cbed7c9f5f41d2de8172357e2e7bd02` |

**Android-Update und Datensicherung** · Die Anwendung behält den Paketnamen `de.toska.buch`. Die geprüfte Test-APK trägt einen anderen Schlüssel als die GitHub-Testversion 0.1.0. Android erlaubt damit kein direktes Update. Wer den bisherigen Schlüssel hat, kann damit eine aktualisierte APK erstellen. Andernfalls vor einer Deinstallation den Synchronisierungsstand prüfen, **jedes Buch über Menü → ZIP-Sicherung sichern** und die ZIP-Dateien außerhalb der App aufbewahren. Wiederherstellung an einem getrennten Profil prüfen. Eine Deinstallation löscht lokale Daten. Die Sicherung enthält das Buch und die Bearbeitungen. Drive-Anmeldedaten und die Warteschlange laufender Übertragungen sind davon ausgenommen.

Die Android-Datei wurde nach dem Upload erneut abgerufen. Der ZIP-Prüfwert und die APK-Signatur (v2) sind gültig. Alle 240 Dateien in `assets` stimmen byteweise mit dem lokalen Build überein. Das Android-Label lautet **+°ღ wiktoria¹⁷★**, der Versionscode ist 2.

- SHA-256 der entpackten APK `34ad8bf95de970bc2ec07edd3415db28a2aed289308234466b611827b90df147`
- SHA-1 des Testzertifikats für [Google OAuth](GOOGLE.md#android) bei dieser APK `56:84:FC:4A:67:FE:C8:CE:A3:5D:30:B2:38:0C:B7:CC:8D:5D:F6:0B`

Für weitere Builds den Fingerabdruck erneut prüfen. Bei Google Drive das bestehende Google-Projekt beibehalten.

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

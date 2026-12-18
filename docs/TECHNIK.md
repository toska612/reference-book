# Technische Entscheidungen und Quellen

## Ausgangspunkt

Der bei der technischen Prüfung leere öffentliche Standardbranch `main` enthielt weder Buildvorgaben noch `AGENTS.md`. Die Umsetzung teilt das Lesemodell und die Oberfläche zwischen beiden Plattformen. Ein früher Versuch hat eine erzeugte PDF in PDF.js geladen, das Wort „Wiese“ in Seitenkoordinaten gefunden und einen dort gespeicherten Kommentar nach dem erneuten Öffnen der Datenbank geprüft. Der Test bleibt in [base.test.ts](../tests/unit/base.test.ts) reproduzierbar.

## Aufbau

| Teil | Verantwortlichkeit und Entscheidung |
| --- | --- |
| [Bibliothek](../src/main.tsx), [Arbeitsbereich](../src/workspace.ts), [Datenmodell](../src/model.ts) | React und TypeScript für gemeinsame Bedienelemente, deutschsprachige Beschriftungen, Dokumentauswahl, Verlauf, Objektaktionen und Ansichten. |
| [Leser](../src/Reader.tsx), [Anordnung](../src/Document.tsx), [Fläche](../src/Surface.tsx) | PDF.js zeichnet die Originaldarstellung mit vorhandenen Formularansichten. Eigene Ebenen für Text, Verweise, Treffer und Zeichnungen erlauben Stift- und Mausinteraktionen, ohne eine PDF-Engine zu entwickeln. |
| [PDF und OCR](../src/pdf.ts), [Text](../src/text.ts), [Navigation](../src/Sidebar.tsx) | Das vorhandene PDF-Textmodell hat Vorrang. Tesseract.js verarbeitet lokale Rasterbilder, auch Ausschnitte. Wortrechtecke werden aus Bildkoordinaten in die unbeschnittene PDF-Ansicht zurückgerechnet. Verzeichnisvorschläge beruhen auf Zeilen, Schriftgröße, Nummerierung und Seitenverweisen. |
| [Zeichnen](../src/art.ts), [Werkzeuge](../src/Tools.tsx) | Ein gemeinsamer Zeichner erzeugt die Darstellung für Buch, Blatt und Ausgabe. Der Browser liefert Zeigerart, Druck und gegebenenfalls gebündelte Stiftpunkte. Der Objektzustand bleibt in Dokumentpunkten gespeichert. |
| [Handschrift](../src/ink.ts), [Erkennung](../src/handwriting.ts) und [Vorschau](../src/InkDialog.tsx) | Das Zeichnen bewahrt die ursprünglichen Stiftpunkte. Die Glättung berücksichtigt sie beim Zeichnen, Radieren, Erkennen und Ausgeben. Alte Striche behalten ohne die optionalen Stilfelder ihre Darstellung. Für die Erkennung werden nur vollständig umrahmte Stiftstriche auf der aktuellen Fläche ausgewertet. Das Ersetzen prüft die ausgewählten Versionen und speichert Freitext und Löschungen in derselben Transaktion. |
| [Lesetext](../src/ReadingText.tsx), [Umbruch](../src/reflow.ts) | Die PDF-Wörter oder das lokale OCR-Ergebnis jeder Seite bleiben mit der PDF-Seite, den Zeilennummern und der Höhe des Abschnitts verknüpft. Die Buch- und Sammlungsnavigation verwendet dieselben Seitenzahlen in beiden Ansichten. Schrift, Größe, Zeilenabstand und Papierfarbe des Lesetextes liegen pro Buch im lokalen Geräteprofil. |
| [Lokaler Speicher](../src/db.ts), [Drive](../src/sync.ts), [Dialog](../src/DriveDialog.tsx) | IndexedDB und Dexie speichern auch offline Originale, lokale Ansichten, Index, Konfliktfassungen und ausstehende Änderungen. Der Google-Zugriff ist in [GOOGLE.md](GOOGLE.md) beschrieben. |
| [Ausgabe](../src/Print.tsx), [Seitenplan](../src/reportPlan.ts), [PDF](../src/report.ts), [Archiv](../src/archive.ts) | pdf-lib und fontkit setzen Text über mehrere Seiten. Der Seitenplan gruppiert nach Originalseite. Vorschau und PDF benutzen dieselben Bytes. zip.js liest und schreibt das Original blockweise und prüft beim Lesen die Prüfsumme. |
| [Mac](../mac/main.cjs), [Druck](../mac/Print.swift), [Paket](../scripts/mac.mjs) | Electron nutzt eine isolierte, lokal gebündelte Chromium-Laufzeit. Ein abgesicherter Preload stellt definierte Systemaktionen bereit. Teilen über ShareMenu, Ausgabe über den Systemdialog, Drucken mit AppKit und PDFKit. |
| [Android](../android/app/src/main/java/de/toska/buch/MainActivity.java), [Druck](../android/app/src/main/java/de/toska/buch/PDFPrint.java) | AndroidX WebKit liefert die App-Dateien lokal aus. Nachrichten sind auf das Hauptfenster der App beschränkt. Dateiauswahl über Storage Access Framework, Datenaustausch über FileProvider, Druck über PrintDocumentAdapter, Vorlesen über TextToSpeech. |
| [Tests](../tests), [Build](../.github/workflows/build.yml) | Vitest, Chromium mit Playwright, paketierter Electron-Test, Gradle und macOS-Paketierung. Der Workflow ist auf öffentliche Repositories begrenzt und verwendet Standardrechner. |

## Speicher und Grenzen

- Ein SHA-256-Wert identifiziert das unveränderte Original. Die Seitenkennung kombiniert diesen Wert mit der PDF-Position ab 1. Gedruckte Seitennummern sind einstellbare Bezeichnungen. Jede Sammlung enthält ihre Seiten einmal in aufsteigender PDF-Reihenfolge. Beim Lesen älterer Sicherungen oder synchronisierter Daten sortiert die App eine Kopie der Seitenliste. Die gespeicherten Versionen bleiben beim Öffnen unverändert. Ein Blatt hat eine eigene ID und verweist auf eine Buchstelle.
- Ursprung der Seitenfläche ist die linke obere Ecke der PDF.js-Ansicht bei Skalierung 1 einschließlich der im PDF angelegten Grunddrehung. Beschnitt, zusätzliche Drehung und Zoom werden für Darstellung und Zeigerposition in entgegengesetzter Richtung angewandt. Die Strichstärke bleibt in Dokumentpunkten.
- Der Leser fordert PDF-Abschnitte zu 512 KiB an. Die Fensterberechnung lädt Nachbarseiten vor, Miniaturen entstehen nahe dem sichtbaren Bereich. Renderflächen haben Pixelgrenzen. Die OCR läuft in einem lokalen Worker. Ein abgebrochener Durchlauf verwendet vorhandene Ergebnisse beim nächsten Start wieder. Die Suche liest gespeicherte Seiten in Gruppen.
- Eine lokale Transaktion schreibt eine Änderung und ihren Übertragungsauftrag. Versionsvektoren halten gleichzeitige Bearbeitungen einschließlich Löschungen auseinander. Eine Auflösung fasst erst nach ausdrücklicher Auswahl die bekannten Versionen zusammen. Die zuletzt geöffnete Ansicht liegt separat im Geräteprofil. Eine neuere gemeinsame Leseposition kann beim Öffnen übernommen werden.
- Drive speichert Originale unter ihrem Inhaltswert und fasst bis zu 50 Änderungen in unveränderlichen JSON-Dateien zusammen. Übertragungen verwenden Blöcke von 4 MiB. Eine Bestätigung entfernt nur die übertragenen Änderungen. Die Inhalte einer vollständigen ZIP-Sicherung liegen in `Original.pdf` und `Buch.json`, Schema 1. Bilder eigener Sticker sind als Daten-URLs enthalten. Autorisierung und Übertragungszustände sind ausgeschlossen.
- Textnotizen im Bericht sind gesetzter PDF-Text. Originalseiten werden in der Ausgabe mit PDF.js gerastert und mit sichtbaren Anmerkungen zusammengeführt, gewöhnlich bei 144 dpi. Interaktive Links, editierbare Formularfelder und die ursprüngliche durchsuchbare Textebene bleiben im gesicherten Original. Berichte, sehr umfangreiche Indizes, Bildanhänge und der ZIP-Datenbestand benötigen freien Arbeitsspeicher. Gerätegrenzen für umfangreiche echte Buchscans sind zu ermitteln.
- Komplexe Tabellen, mehrere Spalten, schräge oder kontrastarme Scans sowie ungewöhnliche eingebettete Schriften können Erkennung und Lesereihenfolge beeinträchtigen. Die Tabellenauswahl schätzt Spaltentrenner aus Wortabständen. Bei Verzeichnissen sind die bearbeitbaren Vorschläge vor der Übernahme zu kontrollieren. Für gesperrte PDFs ist eine entsperrte Lesekopie erforderlich.

## Gestaltung und Anpassung

Sieben bearbeitbare Figma-Ansichten bilden Bibliothek, Doppelseite mit Navigation, Schreiben mit Karte und Blatt, Sammlungsraster, Hochformat, Querformat mit Sticker und Druckvorschau ab. Das persönliche Design ist separat verlinkt. Die App läuft ohne Figma-Verbindung. Lora hebt Titel hervor, Inter wird für Schaltflächen und Notizen verwendet. Creme, Blush, Altrosa und Pflaume sind in [app.css](../src/app.css) gebündelt. Die Schleife stammt aus dem Entwurf. Die übrigen eigenen Motive und Illustrationen liegen in [public](../public). Lesefilter wirken auf die Buchfläche.

Für 0.2.0 wurden die sieben Ansichten und die vorhandenen Ebenen für Kopfzeile, Werkzeuge, Seiten und Karte über die Figma-Verbindung geprüft. Die Implementierung übernimmt die Creme- und Blushtöne, Lora, Inter, die Schleife und die abgerundeten Komponenten. Beim weiteren Abruf wurde das Aufruflimit des Starter-Tarifs erreicht. Die Aktualisierung der Entwurfsdatei mit dem neuen Schriftzug und den geänderten Bedienzuständen bleibt offen. Den Stand der laufenden App zeigen die [Browseraufnahmen](../README.md#neu-in-version-020).

### Anzeigename und Bestandsschutz

`displayName` in [package.json](../package.json) enthält **+°ღ wiktoria¹⁷★**. Die Oberfläche verwendet Lora Bold Italic, Inter und lokale Noto-Schriften. Das offene ღ wird im Schriftzug zusätzlich als Vektorkontur nach der Fotovorlage gezeichnet. Der zugängliche Name enthält die unveränderten Unicode-Zeichen. Die Schrift im Betriebssystem, im Browser-Tab und auf dem Android-Startbildschirm bestimmt die jeweilige Plattform.

Der Browserseitentitel in [index.html](../index.html), das Android-Label im [Gradle-Modul](../android/app/build.gradle) und das macOS-Anzeigefeld `CFBundleDisplayName` entsprechen diesem Namen. `productName` bleibt für Dateinamen und den bisherigen Electron-Profilordner `Buch-App` reserviert. [Der Desktop-Start](../mac/main.cjs) legt die Pfade vor dem Wechsel des Anzeigenamens fest. `de.toska.buch`, `buch://app`, `https://appassets.androidplatform.net`, IndexedDB `BuchApp`, lokaler Geräteschlüssel, Drive-Zuordnungen und Sitzungsdatei bleiben bestehen. Der Wechsel erfordert keine Datenbankmigration. Ein anderer Android-Signierschlüssel kann trotzdem eine direkte Aktualisierung verhindern.

Farbe und Deckkraft bleiben Teil jeder Anmerkung. Die letzte Werkzeugwahl liegt im Geräteprofil. Neue mehrzeilige Markierungen teilen eine optionale Gruppenkennung. Alte, separat gespeicherte Zeilen bleiben unabhängig editierbar, da sich ihre Zusammengehörigkeit nicht zuverlässig rekonstruieren lässt. Beim Radieren erhalten direkte Treffer Vorrang vor Treffern im Toleranzbereich. Die Zeichenreihenfolge entscheidet bei Überlagerung. Der Radierzug wird erst beim Loslassen als gemeinsame lokale Transaktion gespeichert.

Die Position von Randkarten bleibt in PDF-Punkten gespeichert. Die Seitentransformation projiziert den Anker vor der Bündelung auf Bildschirmkoordinaten. Der Platz für die 44 Pixel großen Schaltflächen liegt außerhalb der beschnittenen Seite. Blätter, Sticker und importierte PDF-Anmerkungen werden durch den Radierer im Buch nicht gelöscht.

### Lesetext und Handschrift

Der Umbruch folgt der Reihenfolge der gelieferten Zeilen. Wortabstände, Schriftgrößen und Zeilenabstände liefern Hinweise auf Absätze, Überschriften, Spalten und Fußnoten. Große Abstände führen zu vorformatierten Zeilen mit Tabulatoren. Die Reihenfolge komplexer Tabellen und mehrspaltiger Seiten kann abweichen. Beim Wechsel zur Originalseite orientiert sich die App am ersten sichtbaren Absatz. Bilder, Verweise und eigene Anmerkungen bleiben im PDF-Layout. Das Buch selbst bleibt unverändert.

Die lokale Handschrifterkennung gruppiert Striche anhand ihrer Lage zu Zeilen und getrennten Zeichen. Das mitgelieferte millirec-Modell erkennt lateinische Buchstaben und Ziffern. Für Umlaute werden zwei Punkte über einem Vokal berücksichtigt. Die alternative Zeilenerkennung nutzt Tesseract auf einem Bild der ausgewählten Striche ohne Buchhintergrund. Verbundene Schreibschrift, Satzzeichen und überlappende Zeichen sind fehleranfällig. Die Vorschau lässt sich vor der Übernahme bearbeiten.

Die vier zusätzlichen Schriften werden mit der App ausgeliefert. Notizblätter, Freitexte, Textfelder und Karten speichern die Schrift im jeweiligen Eintrag. Der PDF-Bericht bettet die verwendeten Schriftschnitte als Teilmenge ein. Für die geräteabhängigen generischen Schriften „Serifen“ und „Schreibmaschine“ verwendet der Bericht Inter. Die Lesetext-Einstellungen verändern die PDF-Ausgabe nicht.

### Spätere Scanaufbereitung

- **Begradigung** lohnt sich bei einheitlich schiefen Zeilen und kann die OCR verbessern. Eine spätere Funktion sollte den Winkel pro Seite schätzen, eine Vorschau anbieten und eine umkehrbare Abbildung für Textrechtecke und Anmerkungen mitführen.
- **Buchfalzkorrektur** ist vor allem bei stark gekrümmten Zeilen in gebundenen Vorlagen hilfreich. Sie benötigt ein nichtlineares Verzerrungsmodell und eine Qualitätskontrolle am Innenrand. Für flache Scans ist der zusätzliche Aufwand meist entbehrlich. Beide Korrekturen sollten eine abgeleitete Ansicht erzeugen und das Original erhalten.

## Vorbilder, Komponenten und Lizenzen

Die [Okular-Menüs](https://github.com/KDE/okular/blob/518e5cc44915c29d5589de89574dc5760430adcd/part/part.rc) und das [Handbuch](https://docs.kde.org/stable_kf6/en/okular/okular/index.html) dienten der Prüfung von Ansicht, Auswahl und Navigation. Bei KOReader wurden die [Verzeichnislogik](https://github.com/koreader/koreader/blob/master/frontend/apps/reader/modules/readertoc.lua) und das [Handbuch](https://koreader.rocks/user_guide/) herangezogen. Für Scan-PDFs gibt es einen eigenen Erkennungsweg. Aus Okular (GPL) und KOReader (AGPL) wurde kein Quellcode übernommen.

| Abhängigkeit | Lizenz und Referenz |
| --- | --- |
| PDF.js und PDF-Worker | Apache-2.0, [Beispiele](https://mozilla.github.io/pdf.js/examples/) und [Anzeige-API](https://github.com/mozilla/pdf.js/blob/master/src/display/api.js). Mitgelieferte CMaps, Schriften, Profile und WASM-Komponenten haben eigene Hinweise. |
| Tesseract.js, Tesseract und Sprachdaten | Apache-2.0, [Worker-API](https://github.com/naptha/tesseract.js/blob/master/docs/api.md). Die npm-Verpackungen der Sprachdaten weisen MIT aus. |
| React, React DOM, pdf-lib, fontkit, Zod, noble-hashes | MIT. [PDF-Erzeugung](https://pdf-lib.js.org/) und [Datenprüfung](https://zod.dev/). |
| Dexie und React-Anbindung, zip.js | Apache-2.0 für [Dexie](https://dexie.org/), BSD-3-Clause für [zip.js](https://gildas-lormeau.github.io/zip.js/). |
| [millirec](https://github.com/triplelog/millirec) | MIT. Der Build übernimmt die lokale Variante `char-cnn` mit dem auf EMNIST trainierten Modell `all`. |
| Inter, Lora, Playfair Display, Cormorant Garamond, Dancing Script, Caveat, Noto Sans Georgian, Noto Sans Symbols 2, Lucide | SIL OFL 1.1 für die Schriften. [Lucide](https://lucide.dev/license) mit ISC und Hinweisen zu Feather. |
| Electron, Apple-Systemframeworks | Electron MIT mit den im Paket enthaltenen Chromium-Hinweisen. [Schlüsselbundzugriff](https://www.electronjs.org/docs/latest/api/safe-storage), [PDFKit](https://developer.apple.com/documentation/pdfkit/pdfdocument). |
| AndroidX, Google Play-Dienste | AndroidX unter Apache-2.0, Google Play-Dienste unter den [Google-Bedingungen](https://developers.google.com/terms). [Lokale Inhalte](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content), [Stift](https://developer.android.com/develop/ui/views/touch-and-input/stylus-input/advanced-stylus-features), [Druck](https://developer.android.com/training/printing/custom-docs). |

Die genauen JavaScript-Versionen stehen in [package-lock.json](../package-lock.json), die Android-Abhängigkeiten in [build.gradle](../android/app/build.gradle). [Das Lizenzskript](../scripts/licenses.mjs) übernimmt beim Build die vorhandenen Lizenzdateien der ausgelieferten npm-Bibliotheken und PDF-Ressourcen. Abruf in der App unter **Einstellungen → Lizenzen**.

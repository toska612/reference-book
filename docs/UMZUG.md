# Von der Webvorschau auf Mac und Tablet

## Einmalig umziehen

1. Im bisherigen Browser das Buch öffnen, **Lokal speichern** und über das Menü eine **ZIP-Sicherung** herunterladen. Die ZIP enthält auch die PDF. Unverändert an einem privaten Ort aufbewahren. Den Browserstand erst aufgeben, wenn die Übernahme geprüft ist.
2. Beide [Apps installieren](../README.md#installation-und-start). Auf einem Mac mit Apple-Chip die ARM64-Ausgabe nehmen. Für Android eine mit einem dauerhaft aufbewahrten Schlüssel signierte Version verwenden. Jedes Gerät hat anfangs seine eigene Bibliothek.
3. Optional zuerst den [Abgleich über Google Drive](GOOGLE.md) mit einem kleinen Probebuch testen. Schon die erste Verbindung überträgt die gesamte Bibliothek. Auf dem Mac eine Notiz erstellen, erst dort und dann auf dem Tablet synchronisieren. Auf beiden Geräten den Zeitpunkt des letzten Abgleichs und die Zahl ausstehender Änderungen prüfen. Auf dem Tablet ein Lesezeichen setzen und den Weg zurück testen.
4. In der Mac-Bibliothek auf das Schild **Sicherungen → ZIP prüfen und wiederherstellen** klicken. ZIP wählen. Titel, Seitenzahl und die Anzahl von Blättern, Markierungen, Lesezeichen und Sammlungen kontrollieren. Erst **Wiederherstellen** schreibt in die Bibliothek. Eine bekannte Markierung und eine Notiz öffnen und den Stand nach einem Neustart kontrollieren.
5. Bei aktivem Drive zuerst auf dem Mac und danach auf dem Tablet **Jetzt synchronisieren**. Die ZIP nur auf dem Mac einlesen. Ohne Drive lässt sie sich separat auf das Tablet kopieren und dort ebenfalls einlesen. Danach laufen die beiden lokalen Stände unabhängig weiter.

## Sicherungen im Alltag

Unter **Sicherungen → Ordner wählen und sichern** auf jedem Gerät einen eigenen privaten Ordner außerhalb der App wählen. Dabei wird sofort gesichert, sofern Bücher vorhanden sind. Die ZIP-Dateien enthalten lesbare Bücher und Notizen. Den Ordner auf einem zweiten Datenträger sichern, etwa per Time Machine. Bei einem Geräteverlust hilft eine Kopie auf demselben Gerät allein wenig.

- Solange die App sichtbar ist, prüft sie nach dem Start, beim Zurückkehren und etwa einmal pro Minute, ob eine Sicherung fällig ist. Nach Inhaltsänderungen gibt es am ersten passenden Tag eine Sicherung je Buch. Wenn heute schon gesichert wurde, kommen spätere Änderungen am nächsten aktiven Tag mit. Für eine sofortige Kopie **Jetzt sichern** wählen. Reines Blättern löst keine zusätzliche Kopie aus.
- Bei aktiver Automatik wird vor dem Erweitern und beim Wechsel der Buchfassung zusätzlich gesichert. Schlägt das fehl, bleibt die bestehende Fassung aktiv. Die interne Versionsgeschichte bleibt unabhängig von der Ordnerwahl erhalten.
- Zu jedem Buch bleiben in diesem Ordner die sieben letzten von dieser Installation verwalteten ZIPs erhalten. Manuelle Kopien über die Schaltflächen im Sicherungsfenster zählen mit. Die App prüft die PDF-Dateien und liest die neue ZIP zur Kontrolle erneut ein, bevor sie ältere, unveränderte Kopien entfernt. Umbenannte Dateien, frühere Ordner und separat abgelegte ZIPs selbst verwalten.
- Große Bücher brauchen Platz. Jede ZIP enthält das Original und alle gespeicherten PDF-Fassungen. Für die nächste Kopie wird zusätzlicher freier Speicher benötigt. Bei **Sicherung prüfen** Speicher und Ordnerzugriff prüfen, dann **Jetzt sichern**. Zuletzt gesichert zeigt das Protokoll des Geräts. Dateien können außerhalb der App verschoben worden sein.
- ZIPs werden beim Wiederherstellen zusammengeführt. Ein neuerer Bearbeitungsstand bleibt erhalten. Bei einem vorhandenen Buch kannst du mit dem zusätzlichen Häkchen gelöschte Einträge aus der ZIP zurückholen. Gleichzeitige Änderungen unter **Google Drive** überprüfen. Auch Löschungen werden synchronisiert.

## Updates

Vor einem manuellen Update unter **Sicherungen → Vor Update sichern** wählen und den Abschluss prüfen. Der Installer kann diesen Schritt nicht in der alten App auslösen. Nach einem Versionswechsel legt die aktive Automatik beim Öffnen eine neue Kopie an. Den Speicher der App erhalten. Auf dem Mac nur die App in Programme ersetzen. Auf Android braucht das Update dieselbe Paketkennung, den gleichen privaten Signaturschlüssel und einen höheren Versionscode. Die wechselnden Debug-Pakete aus GitHub Actions sind nur für Tests geeignet.

Für eine eigene Android-Ausgabe im sauberen Checkout nach `npm ci` und `npm run build` im Ordner `android` den Befehl `./gradlew :app:assembleRelease` ausführen. Die Datei `app/build/outputs/apk/release/app-release-unsigned.apk` mit dem Android-Werkzeug `apksigner sign` außerhalb des Projekts signieren. Mit `apksigner verify --verbose --print-certs` die Signatur prüfen. Den privaten Schlüssel verschlüsselt separat sichern. Der öffentliche SHA-1-Fingerabdruck gehört in den [Android-Client für Google Drive](GOOGLE.md).

# Google Drive einrichten

Die lokale Bibliothek ist sofort nutzbar. Die Drive-Anbindung benötigt ein eigenes Google-Cloud-Projekt mit passenden OAuth-Clients. Es sind keine persönlichen IDs oder Tokens hinterlegt. Die [Beispielkonfiguration](oauth.example.json) zeigt die Zuordnung der Felder. Sie dient als Vorlage und wird von der App nicht eingelesen. Echte Werte weder hier eintragen noch in Git, Screenshots oder Protokolle übernehmen.

## Ein Projekt für beide Geräte

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein eigenes Projekt anlegen oder auswählen. Unter **APIs und Dienste → Bibliothek** die **Google Drive API** aktivieren.
2. Unter **Google Auth Platform** die App-Informationen und den Zielgruppentyp einrichten. Für ein privates Konto typischerweise **Extern** auswählen und während der Testphase das eigene Konto als Testnutzer hinzufügen.
3. Unter **Datenzugriff** nur `https://www.googleapis.com/auth/drive.appdata` für diese App vorsehen. Der Anwendungsordner ist in der normalen Drive-Dateiansicht verborgen. Er wird von Clients desselben Projekts und desselben Kontos gemeinsam genutzt.
4. Im selben Projekt unter **Clients** jeweils eine Kennung für **Desktop-App** und **Android** erstellen. Es ist kein eigener Webserver erforderlich.

## macOS

Die Desktop-Client-ID und den zugehörigen Clientschlüssel aus den heruntergeladenen OAuth-Daten bereithalten. **Google Drive** in der Bibliothek öffnen, die beiden Werte eintragen und **Verbinden und abgleichen** wählen. Im Standardbrowser das richtige Konto bestätigen und zur App zurückkehren. Die temporäre lokale Rückleitung auf `127.0.0.1` mit wechselndem Port erlischt nach drei Minuten. Bei Ablauf oder Widerruf in der App lokal abmelden und erneut verbinden. Im Testmodus können Google-Autorisierungen nach wenigen Tagen ablaufen.

`mac/oauth.cjs` verwendet den Systembrowser, PKCE mit S256 und einen zufälligen Statuswert. Clientdaten und Refresh-Token werden mithilfe von Electrons `safeStorage` und dem macOS-Schlüsselbund verschlüsselt in `drive-session.bin` im App-Profil gespeichert. Kurzlebige Zugriffstokens werden nur im Speicher verwendet.

## Android

Für den Android-Client den Paketnamen `de.toska.buch` und den SHA-1-Fingerabdruck **der tatsächlich installierten Signatur** registrieren. Die App verwendet Google Play-Dienste und den Android-Autorisierungsdialog. Der Android-Client wird anhand von Paket und Zertifikat erkannt. Der Clientschlüssel des Macs gehört ausschließlich in die Mac-App.

Für einen eigenen Build zeigt Gradle den Fingerabdruck der Variante `debug`.

```sh
cd android
./gradlew :app:signingReport
```

Für ein bereits gebautes Paket im Projektstamm den Pfad gegebenenfalls an den Download anpassen.

```sh
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --print-certs android/app/build/outputs/apk/debug/app-debug.apk
```

Die Zeile `Signer #1 certificate SHA-1 digest` verwenden. Bei abweichenden Signaturen je Signatur einen Android-Client anlegen. Auf dem Tablet Play-Dienste aktualisieren, unter **Google Drive** verbinden und dasselbe Konto wie am Mac wählen. Die App ruft Zugriffstokens über `AuthorizationClient` ab und speichert keinen Android-Refresh-Token. Eine fehlende Registrierung, ein Konto außerhalb der Testgruppe oder fehlende Play-Dienste verhindern die Autorisierung.

## Abgleich und Fehlerfälle

- Das erste Verbinden überträgt alle lokalen Bücher einschließlich ihrer Zusatzdaten. Vor dem ersten Abgleich auf beiden Geräten ZIP-Sicherungen anlegen. Das gespeicherte Konto wird über die Drive-Kennung geprüft. Das schützt vor versehentlicher Vermischung bei einem Kontowechsel.
- Die Synchronisierung startet bei der Rückkehr zur App, wenn das Netz wieder verfügbar ist, nach etwa 3,5 Sekunden Bearbeitungspause und periodisch bei geöffneter App. **Jetzt synchronisieren** ruft den Abgleich direkt auf. Für geräteübergreifendes Weiterlesen zuerst auf dem abgebenden und dann auf dem empfangenden Gerät abgleichen und das Buch neu öffnen.
- Bei einer Unterbrechung bleiben abgeschlossene lokale Eingaben und ausstehende Änderungen erhalten. Nach Wiederverbindung erneut abgleichen. Abgelaufene Upload-Sitzungen starten neu. Große Downloads setzen mit dem ersten fehlenden Block fort.
- Die Ansicht zeigt die Kontoauslastung, sofern Drive sie liefert. Bei vollem Konto Platz freigeben, dann erneut synchronisieren. Alte Änderungsdateien bleiben in Drive liegen und kosten Speicher. Keine kostenpflichtige Erweiterung wird ausgelöst.
- Unter **Google Drive → Gleichzeitige Änderungen** beide Versionen vergleichen. Vor der Entscheidung bei Bedarf eine ZIP-Sicherung anlegen. Die ausdrücklich gewählte Fassung löst den Konflikt. Das gilt auch bei einer parallelen Löschung. Zwei unabhängig neu angelegte Notizen bleiben beide erhalten.
- **Lokal abmelden** stoppt den automatischen Abgleich, entfernt die lokale Mac-Sitzung und belässt Bücher sowie Kontozuordnung im Profil. Für einen Widerruf [Google-Kontoverbindungen](https://myaccount.google.com/connections) verwenden. Der App-Ordner ist keine unabhängige Datensicherung und hat keine zusätzliche Ende-zu-Ende-Verschlüsselung durch die App.

## Prüfumfang

Die Übertragungs- und Zusammenführungslogik ist automatisiert mit einer simulierten Gegenstelle geprüft. Der echte Test mit zwei autorisierten Apps, einem Konto, realem Speicherstand, Netzunterbrechung und den Antworten von Drive steht aus. Die Browser-Testansicht kann keine Google-Anmeldung durchführen.

[Desktop-OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) · [Android-Autorisierung](https://developer.android.com/identity/authorization) · [Drive-App-Daten](https://developers.google.com/workspace/drive/api/guides/appdata) · [Wiederaufnehmbare Uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads) · [Teil-Downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads)

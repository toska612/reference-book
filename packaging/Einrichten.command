#!/bin/zsh
set -eu
cd "$(dirname "$0")"
if [[ "$(uname -s)" != Darwin ]]; then
  print -u2 "Dieses Paket wird auf einem Mac fertiggestellt."
  exit 1
fi
if ! /usr/bin/xcrun --find swiftc >/dev/null 2>&1; then
  print -u2 "Bitte die Xcode Command Line Tools installieren und Einrichten.command erneut öffnen."
  exit 1
fi
app="Vorlage/Buch-App.app"
cpu="$(/usr/bin/lipo -archs "$app/Contents/MacOS/Buch-App")"
case "$cpu" in
  arm64)
    if [[ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" != 1 ]]; then
      print -u2 "Dieser Mac benötigt die Intel-Ausgabe (x64)."
      exit 1
    fi
    ;;
  x86_64)
    if [[ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]]; then
      print -u2 "Für diesen Mac bitte die Ausgabe für Apple-Chips (arm64) verwenden."
      exit 1
    fi
    ;;
  *) print -u2 "Unbekanntes Programmformat."; exit 1 ;;
esac
print "Prüfe Programmdateien …"
/usr/bin/shasum -a 256 -c SHA256SUMS >/dev/null
dest="$(/usr/bin/mktemp -d "$PWD/Buch-App-XXXXXX")"
/bin/mkdir "$dest/Programme"
/usr/bin/ditto "$app" "$dest/Programme/Buch-App.app"
target="$dest/Programme/Buch-App.app"
print "Kompiliere die Druckhilfe und signiere das lokale App-Paket …"
/usr/bin/xcrun swiftc -O -target "$cpu-apple-macos13.0" Print.swift -o "$target/Contents/Resources/BuchPrint"
displayName="+°ღ wiktoria¹⁷★"
/usr/bin/plutil -replace CFBundleDisplayName -string "$displayName" "$target/Contents/Info.plist"
/usr/bin/codesign --force --deep --sign - "$target"
/usr/bin/codesign --verify --deep --strict "$target"
/usr/bin/hdiutil create -format UDZO -volname "$displayName" -srcfolder "$dest/Programme" "$dest/Buch-App.dmg"
/usr/bin/hdiutil verify "$dest/Buch-App.dmg"
print "Die App liegt jetzt im Installationsabbild. Öffne Buch-App.dmg und ziehe die App nach Programme."
/usr/bin/open -R "$dest/Buch-App.dmg"

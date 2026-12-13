#!/bin/zsh
# Builds the website-download version of Drift for Mac: archive, sign with
# Developer ID, notarize with Apple, staple, wrap in a DMG, and write the
# latest.json the app checks for updates.
#
#   cd mac && scripts/release.sh            # version from project.yml
#
# Needs: the "Developer ID Application: RIDI LABS LLC" certificate in the
# keychain, the "Drift Mac Developer ID" and "Drift Mac Filter Developer ID"
# profiles installed, and Xcode signed in to the team (notarization goes
# through Xcode's account, so no app-specific password is involved).
#
# Output: build/release/Drift.dmg, Drift-<version>.dmg and latest.json.
# Copy both into the website repo (DriftLandingPage/public/mac/), then delete
# build/ to keep disk use down.
set -euo pipefail
cd "${0:A:h}/.."

VERSION=$(grep -m1 'MARKETING_VERSION' project.yml | sed -E 's/.*"(.*)".*/\1/')
OUT=build/release
ARCHIVE=build/Drift.xcarchive
DMG="$OUT/Drift-$VERSION.dmg"
URL_BASE="https://driftproductivity.com/mac"

rm -rf build && mkdir -p "$OUT"
xcodegen -q

echo "▸ Archiving $VERSION"
xcodebuild -project DriftMac.xcodeproj -scheme DriftMac -configuration Release \
  -derivedDataPath build/dd -archivePath "$ARCHIVE" archive -quiet

cat > build/export.plist <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>developer-id</string>
  <key>teamID</key><string>3YUK3GTP3T</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Developer ID Application</string>
  <key>destination</key><string>upload</string>
  <key>provisioningProfiles</key><dict>
    <key>com.sanghani.drift.mac</key><string>Drift Mac Developer ID</string>
    <key>com.sanghani.drift.mac.filter</key><string>Drift Mac Filter Developer ID</string>
  </dict>
</dict></plist>
PLIST

echo "▸ Signing and sending to Apple's notary service"
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist build/export.plist \
  -exportPath build/upload -allowProvisioningUpdates

echo "▸ Waiting for notarization"
for i in {1..60}; do
  if xcodebuild -exportNotarizedApp -archivePath "$ARCHIVE" -exportPath build/notarized 2>/dev/null; then
    break
  fi
  sleep 30
done
APP=build/notarized/Drift.app
[[ -d $APP ]] || { echo "Notarization didn't finish; check Xcode's Organizer."; exit 1; }
spctl -a -vv -t exec "$APP"

echo "▸ Building the disk image"
STAGE=build/dmg && mkdir -p $STAGE
ditto "$APP" "$STAGE/Drift.app"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "Drift" -srcfolder "$STAGE" -fs HFS+ -format ULFO -ov "$DMG" -quiet
codesign --sign "Developer ID Application" --timestamp "$DMG"
xcrun notarytool submit "$DMG" --keychain-profile drift-notary --wait 2>/dev/null \
  && xcrun stapler staple "$DMG" \
  || echo "  (DMG not notarized separately: the app inside is, which is what Gatekeeper checks.)"

# A fixed name for the download page, and a versioned one for the update
# check (so a cached old file is never served as the new version).
cp "$DMG" "$OUT/Drift.dmg"

cat > "$OUT/latest.json" <<JSON
{
  "version": "$VERSION",
  "url": "$URL_BASE/Drift-$VERSION.dmg",
  "notes": ""
}
JSON

echo "✓ $DMG ($(du -h "$DMG" | cut -f1))"
echo "  Next: copy $OUT/* to DriftLandingPage/public/mac/, deploy, then rm -rf mac/build"

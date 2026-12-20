#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="build/Amesroom Studio.app"
resources="$app/Contents/Resources"
icons=build/Amesroom.iconset
mkdir -p "$app/Contents/MacOS" "$resources" "$icons" build/cache
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" site/images/icon.png --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z "$((2 * size))" "$((2 * size))" site/images/icon.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil --convert icns "$icons" --output "$resources/Amesroom.icns"
cp Mac/Mark.png "$resources/Mark.png"
swiftc -swift-version 6 -parse-as-library -target "$(uname -m)-apple-macosx15.0" \
  -module-cache-path build/cache Mac/Sources/SceneForge/*.swift -o "$app/Contents/MacOS/AmesroomStudio"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>app.sceneforge.local.preview</string>
  <key>CFBundleExecutable</key><string>AmesroomStudio</string>
  <key>CFBundleIconFile</key><string>Amesroom</string>
  <key>CFBundleName</key><string>Amesroom Studio</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
</dict>
</plist>
PLIST
codesign --force --sign - "$app"

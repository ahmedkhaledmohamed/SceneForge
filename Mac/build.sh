#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app=build/SceneForge.app
mkdir -p "$app/Contents/MacOS" build/cache
swiftc -swift-version 6 -parse-as-library -target "$(uname -m)-apple-macosx15.0" \
  -module-cache-path build/cache Mac/Sources/SceneForge/*.swift -o "$app/Contents/MacOS/SceneForge"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>app.sceneforge.local.preview</string>
  <key>CFBundleExecutable</key><string>SceneForge</string>
  <key>CFBundleName</key><string>SceneForge</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
</dict>
</plist>
PLIST
codesign --force --sign - "$app"

#!/usr/bin/env bash
# Smart Manager Local Mirror — نفس mirror/build.ps1 من لينكس: محتاج SDK مايكروسوفت الرسمي (فيه Microsoft.NET.Sdk.WindowsDesktop) زي signer/build.sh
#   DOTNET_ROOT=/path/to/ms-sdk PG_ZIP=… POSTGREST_ZIP=… bash mirror/build.sh
# الـSDK المبني من مصدر أوبونتو (اللي هنا) ما يقدرش يبني Mirror.App (WinForms) ⇒ يبني Core/Host/Tests بس (bash mirror/build.sh core)
set -euo pipefail
cd "$(dirname "$0")/.."
DOTNET="${DOTNET_ROOT:+$DOTNET_ROOT/}dotnet"; export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
VER=$(sed -n 's/.*public const string Version = "\([0-9.]*\)".*/\1/p' mirror/app/src/Mirror.Core/Config.cs)
if [ "${1:-}" = "core" ]; then "$DOTNET" build mirror/app/src/Mirror.Host/Mirror.Host.csproj -c Release -nologo && "$DOTNET" test mirror/app/tests/Mirror.Tests/Mirror.Tests.csproj -nologo; exit; fi
OUT=dist/mirror; APP=$OUT/SmartManagerMirror; rm -rf "$OUT"; mkdir -p "$APP" mirror/app/src/Mirror.App/assets
cp signer/src/SmartSigner.App/assets/app.ico signer/src/SmartSigner.App/assets/sh_tile.png mirror/app/src/Mirror.App/assets/
"$DOTNET" publish mirror/app/src/Mirror.App/Mirror.App.csproj -c Release -o "$APP"; rm -f "$APP"/*.pdb "$APP"/*.xml
cp -r mirror/db "$APP/db"; rm -rf "$APP/db/tools"; mkdir -p "$APP/app" "$APP/vendor"; cp index_web.html "$APP/app/index_web.html"
node mirror/engine/build.mjs "$APP/app/engine"   # محرك قراءات الحسابات من غير نت
[ -d mirror/vendor/files ] || node mirror/vendor/fetch.mjs; cp -r mirror/vendor/files "$APP/vendor/files"
mkdir -p "$APP/tools"; for t in bm vat opsw; do cp -r "tools/$t" "$APP/tools/$t"; rm -rf "$APP/tools/$t/node_modules"; done   # (0.3.9) عامل العمليات
[ -n "${PG_ZIP:-}" ] && { unzip -q "$PG_ZIP" -d "$APP"; cp mirror/db/ext/* "$APP/pgsql/share/extension/"; }
[ -n "${POSTGREST_ZIP:-}" ] && { mkdir -p "$APP/postgrest"; unzip -q "$POSTGREST_ZIP" -d "$APP/postgrest"; }
echo portable > "$APP/portable.txt"; echo "$VER" > "$OUT/VERSION"
(cd "$APP" && zip -qr "../SmartManagerMirror-portable.zip" .) && (cd "$OUT" && sha256sum SmartManagerMirror-portable.zip > SmartManagerMirror-portable.zip.sha256)
echo "✔ $OUT — النسخة $VER"

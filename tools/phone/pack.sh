#!/usr/bin/env bash
# بيجمّع node.zip (سكربتات البنك + المشغّل + playwright-core/xlsx بنفس نسخ جهاز المكتب) جوه أصول التطبيق
set -euo pipefail; cd "$(dirname "$0")/../.."; T=$(mktemp -d); mkdir -p "$T/tools/bm" "$T/tools/opsw" android/app/src/main/assets
cp android/node/*.cjs "$T/"; cp tools/opsw/runner.mjs "$T/tools/opsw/"
for f in bank_balance bank_transfer lib bal_fast bm_stmt_parse tf_aux tf_dry tf_newbene tf_verify; do cp "tools/bm/$f.mjs" "$T/tools/bm/"; done
(cd "$T" && npm i --silent --no-audit --no-fund --prefix "$T" playwright-core@1.49.1 xlsx@0.18.5 unorm@1.6.0 && rm -rf node_modules/playwright-core/lib/vite node_modules/xlsx/dist/*.map package-lock.json package.json)
B=$(mktemp -d); npm i --silent --no-audit --no-fund --prefix "$B" @babel/core@7.26.0 @babel/plugin-transform-unicode-property-regex@7.25.9
node tools/phone/lower_u.mjs "$B/node_modules" "$T"/tools/bm/*.mjs "$T"/tools/opsw/*.mjs
rm -f android/app/src/main/assets/node.zip; (cd "$T" && zip -qr - .) > android/app/src/main/assets/node.zip; ls -la android/app/src/main/assets/node.zip; echo "$T"

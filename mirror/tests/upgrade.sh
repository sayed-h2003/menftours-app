#!/usr/bin/env bash
# ترقية جهاز شغال: بيتملي بنسخة قديمة (برنامجها وملفات قاعدتها) من سحابة قبل 809، وبعدين البرنامج الجديد يتحط فوقه من غير مسح ⇒ الشاشات لازم تفتح.
#   HOSTBIN=<mirror-host القديم> DBDIR=<mirror/db القديم> bash mirror/tests/upgrade.sh <schema.sql> <postgrest> <فولدر الشغل>
set -euo pipefail; ROOT=$(cd "$(dirname "$0")/../.." && pwd); D=$3; HN=$ROOT/mirror/app/src/Mirror.Host/bin/Debug/net8.0/mirror-host
q() { psql -h 127.0.0.1 -p 55961 -U postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
bash "$ROOT/mirror/tests/sync_env.sh" up "$1" "$2" "$D" "$ROOT/supabase/782_mirror_live.sql" 2>&1 | tail -6
echo "قبل الترقية: store_meta=$(q -d dev -Atc 'select count(*) from store_meta') hb_snap=$(q -d dev -Atc 'select count(*) from hb_snap')"
q -c "alter role mirror nosuperuser"; q -d cloud -1 -At -f "$ROOT/supabase/809_mirror_hb.sql" | tail -1; q -d cloud -c "$(sed "s/'app_secrets', 'gas_props',/'bm_otp', &/" <<< "$(q -d cloud -Atc "select pg_get_functiondef('mirror_skip(text)'::regprocedure)")")"; q -c "alter role mirror superuser"
SMM_CONFIG="$D/dev/mirror.json" "${HOSTBIN}" backup --force | tail -1; mv "$D"/dev/backups/smp_*.dump "$D/dev/backups/smp_$(date -d yesterday +%F).dump"   # نسخة قديمة فيها هاشات
echo "سر على الجهاز قبل الترقية (لازم يتمسك):"; node "$ROOT/mirror/tests/no_secrets.mjs" && { echo "✘ الفحص ما مسكش الهاشات القديمة"; exit 1; } || true
tail -n 2 "$D/pids" | while read -r p; do kill -9 -- "-$p" 2>/dev/null || true; done; sleep 1   # آخر اتنين = postgrest والبوابة بتوع الجهاز
rm -rf "$D/dev/db"; cp -r "$ROOT/mirror/db" "$D/dev/db"; export SMM_CONFIG="$D/dev/mirror.json"
"$HN" ensure-local; "$HN" sync-cloud > "$D/up.log" 2>&1 || true; "$HN" live | tail -1; "$HN" live | tail -1; grep -aE "✖|⚠" "$D/up.log" | head -5 || true
echo "بعد الترقية: store_meta=$(q -d dev -Atc 'select count(*) from store_meta') hb_snap=$(q -d dev -Atc 'select count(*) from hb_snap')"
for a in "postgrest" "gateway --no-online"; do setsid "$HN" $a > "$D/${a%% *}2.out" 2>&1 < /dev/null & echo $! >> "$D/pids"; sleep 3; done
node "$ROOT/mirror/tests/no_secrets.mjs"
grep -q '"File"' "$D/dev/data/backup_clean.json" && [ "$(ls "$D/dev/backups" | grep -c dump)" = 2 ] || { echo "✘ النسخة النضيفة ما اتعملتش أو القديمة اتمسحت لوحدها"; exit 1; }
echo "✔ نسخة نضيفة متأكد منها، والقديمة لسه موجودة لحد ما المدير يوافق"

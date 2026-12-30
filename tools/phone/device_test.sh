#!/usr/bin/env bash
adb install -r test-x86_64.apk; adb shell pm grant com.menftours.smartphone android.permission.POST_NOTIFICATIONS
adb shell dumpsys webviewupdate | grep -i "current" ; adb logcat -G 16M
# أول تشغيل: خدمات جوجل بتتحدّث وبتعيد تشغيل نفسها (وبتقفل أي عملية متوصلة بيها) ⇒ نستنى لما pid بتاعها يثبت 60 ث
L=; k=0; for i in $(seq 1 30); do N=$(adb shell pidof com.google.android.gms.persistent); [ -n "$N" ] && [ "$N" = "$L" ] && k=$((k+1)) || k=0; L=$N; [ $k -ge 6 ] && [ $i -ge 12 ] && break; sleep 10; done; echo "gms ثابت بعد $i"
export PW_NO_LOCAL=1 XLSX_MODULE=/tmp/x/node_modules/xlsx PW_MODULE=/tmp/x/node_modules/playwright-core NODE_OPTIONS="--require $PWD/tools/phone/adb_hook.cjs"
[ "$PART" = upd ] && { bash tools/phone/upd_test.sh; rc=$?; echo "rc=$rc"; [ $rc = 0 ] || adb logcat -d -t 2000 | grep -iE "SMPhone|E AndroidRuntime|PackageInstaller" | tail -60 | cut -c1-300; exit $rc; }
[ "$PART" = agent ] && { NODE_OPTIONS= node tools/phone/agent_test.mjs; rc=$?; echo "rc=$rc"; exit $rc; }
[ "$PART" = push ] && { NODE_OPTIONS= node tools/phone/push_test.mjs; rc=$?; echo "rc=$rc"; exit $rc; }
[ "$PART" = masar ] && { NODE_OPTIONS= node tools/phone/masar_test.mjs; rc=$?; echo "rc=$rc"; exit $rc; }
[ "$PART" = out ] && { NODE_OPTIONS= node tools/phone/out_test.mjs; rc=$?; echo "rc=$rc"; exit $rc; }
[ "$PART" = msg ] && { NODE_OPTIONS= node tools/phone/msg_test.mjs; rc=$?; echo "rc=$rc"; exit $rc; }
[ "$PART" = recv ] && { NODE_OPTIONS= node tools/phone/recv_test.mjs; rc=$?; echo "rc=$rc"; [ $rc = 0 ] || adb logcat -d -s SMPhone:* AndroidRuntime:E | tail -30 | cut -c1-250; exit $rc; }
[ "$PART" = bank ] && { NODE_OPTIONS= node tools/phone/bank_test.mjs; rc=$?; echo "rc=$rc"; [ $rc = 0 ] || adb logcat -d -s SMPhone:* AndroidRuntime:E AutofillManagerService:* | tail -40 | cut -c1-250; exit $rc; }
[ "$PART" = read ] && { NODE_OPTIONS= node tools/phone/read_test.mjs; rc=$?; echo "rc=$rc"; [ $rc = 0 ] || adb logcat -d -s SMPhone:* AndroidRuntime:E AccessibilityManagerService:* | tail -40 | cut -c1-250; exit $rc; }
[ "$PART" = nav ] && { NODE_OPTIONS= node tools/phone/nav_test.mjs; rc=$?; echo "rc=$rc"; [ $rc = 0 ] || adb logcat -d -s SMPhone:* AndroidRuntime:E | tail -30 | cut -c1-250; exit $rc; }
[ "$PART" = dbg ] && { export BM_PWDBG=1; TF_ONLY='مالقاش الحساب|تجربة جافة — داخل بنك مصر \(IBM\)' timeout 900 node tools/bm/transfer_dryrun.mjs | grep -E "^▶ 🧪|✖" | cut -c1-300; adb logcat -d -v time -s SMPHOST:* | grep -v "relay >" | grep '"ev":"out"' | cut -c1-14,40-330 | sed -n '/dry open/,$p' | head -400; exit 1; }
case "$PART" in off*) adb shell input keyevent 223; adb shell dumpsys power | grep -m1 mWakefulness=; PART=${PART#off} ;; esac   # الشاشة مقفولة طول الاختبار
case "$PART" in
  balmain) BM_DRY_SHARD=main timeout 2700 node tools/bm/bm_balance_dryrun.mjs ;;
  bal*) BM_DRY_SHARD=${PART#bal}/8 timeout 2700 node tools/bm/bm_balance_dryrun.mjs ;;
  tf*) TF_SHARD=${PART#tf}/14 timeout 2700 node tools/bm/transfer_dryrun.mjs ;;
  aux*) TF_SHARD=${PART#aux}/1 timeout 2700 node tools/bm/aux_dryrun.mjs ;;
esac
rc=$?; echo "rc=$rc"; cat /tmp/adbfail.log 2>/dev/null; [ $rc = 0 ] || { echo "--- first jobs"; adb logcat -d -v time -s SMPHOST:* SMPhone:* AndroidRuntime:* | head -150 | cut -c1-420; echo "--- tail"; adb logcat -d -t 300 | grep -iE "SMPhone|SMPHOST|AndroidRuntime|chromium|libc  |DEBUG" | tail -80 | cut -c1-400; adb shell dumpsys activity services com.menftours.smartphone | head -30; }; exit $rc

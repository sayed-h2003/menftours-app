#!/usr/bin/env bash
adb install -r test-x86_64.apk; adb shell pm grant com.menftours.smartphone android.permission.POST_NOTIFICATIONS
adb shell dumpsys webviewupdate | grep -i "current" ; adb logcat -G 16M
export PW_NO_LOCAL=1 XLSX_MODULE=/tmp/x/node_modules/xlsx PW_MODULE=/tmp/x/node_modules/playwright-core NODE_OPTIONS="--require $PWD/tools/phone/adb_hook.cjs"
case "$PART" in off*) adb shell input keyevent 223; adb shell dumpsys power | grep -m1 mWakefulness=; PART=${PART#off} ;; esac   # الشاشة مقفولة طول الاختبار
case "$PART" in
  bal*) BM_DRY_SHARD=${PART#bal}/8 timeout 2700 node tools/bm/bm_balance_dryrun.mjs ;;
  tf*) TF_SHARD=${PART#tf}/14 timeout 2700 node tools/bm/transfer_dryrun.mjs ;;
  aux*) TF_SHARD=${PART#aux}/1 timeout 2700 node tools/bm/aux_dryrun.mjs ;;
esac
rc=$?; echo "rc=$rc"; cat /tmp/adbfail.log 2>/dev/null; [ $rc = 0 ] || { echo "--- first jobs"; adb logcat -d -v time -s SMPHOST:* SMPhone:* AndroidRuntime:* | head -150 | cut -c1-420; echo "--- tail"; adb logcat -d -t 300 | grep -iE "SMPhone|SMPHOST|AndroidRuntime|chromium|libc  |DEBUG" | tail -80 | cut -c1-400; adb shell dumpsys activity services com.menftours.smartphone | head -30; }; exit $rc

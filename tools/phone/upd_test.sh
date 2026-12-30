#!/usr/bin/env bash
# تحديث التطبيق من جواه: نسخة 1 متثبّتة ⇒ manifest بنسخة 2 ⇒ إشعار + شاشة ⇒ تنزيل ⇒ مثبّت أندرويد ⇒ النسخة بقت 2 والبيانات زي ما هي
P=com.menftours.smartphone; bad=0; ok() { if eval "$2"; then echo "  ✔ $1"; else echo "  ✖ $1"; bad=1; fi; }
code() { adb shell dumpsys package $P | grep -o "versionCode=[0-9]*" | head -1 | tr -dc 0-9; }
ui() { adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb shell cat /sdcard/u.xml; }
tap() { for i in $(seq 1 25); do B=$(ui | tr '>' '\n' | grep -E "text=\"($1)\"" | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]' | tail -1 | tr -c '0-9\n' ' '); [ -n "$B" ] && { set -- $B; adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); return 0; }; sleep 2; done; echo "  (ما ظهرش: $1)"; return 1; }
echo "▶ تحديث من داخل التطبيق"
mkdir -p /tmp/srv; cp test-v2.apk /tmp/srv/SmartManager.apk; H=$(sha256sum test-v2.apk | cut -d' ' -f1)
man() { echo "{\"code\":$1,\"ver\":\"0.2.0\",\"sha256\":\"$2\",\"size\":$(stat -c%s test-v2.apk),\"notes\":\"تجربة\",\"file\":\"SmartManager.apk\"}" > /tmp/srv/manifest.json; }
cp tools/phone/upd_srv.py /tmp/upd_srv.py; (cd /tmp/srv && exec python3 /tmp/upd_srv.py >/tmp/srv.log 2>&1) & SV=$!; trap 'kill $SV' EXIT; sleep 1; adb reverse tcp:8099 tcp:8099; adb shell appops set $P REQUEST_INSTALL_PACKAGES allow
adb shell am start -W -a android.intent.action.APPLICATION_PREFERENCES -p $P >/dev/null; sleep 3; U=$(ui); ok "شاشة حول التطبيق: المالك والحقوق والإصدار" 'echo "$U" | grep -q "S.H — Smart Software Solutions" && echo "$U" | grep -q "جميع الحقوق محفوظة" && echo "$U" | grep -q "الإصدار 0"'; adb shell input keyevent 4
ok "اختصار «حول التطبيق» على الأيقونة" 'adb shell dumpsys shortcut | grep -A40 "$P" | grep -q "id=about"'
man 1 $H; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 6; ok "نفس النسخة ⇒ ولا إشعار" '[ -z "$(ui | grep "يوجد تحديث")" ] && ! adb shell dumpsys notification --noredact | grep -q "يوجد تحديث"'
adb shell "run-as $P sh -c 'mkdir -p files; echo keep123 > files/keep.txt'"; W1=$(adb shell run-as $P cat files/keep.txt)
# ── التلقائي ──
old() { adb shell am force-stop $P; adb install -r -d test-x86_64.apk >/dev/null; adb shell run-as $P rm -f shared_prefs/dev.xml cache/update.apk; sleep 32; }   # 32 ث: أندرويد بيمنع تحديثين صامتين ورا بعض
until2() { for i in $(seq 1 $1); do [ "$(code)" = 2 ] && return 0; sleep 2; done; return 1; }
adb shell am force-stop $P; man 2 $(printf 'a%.0s' $(seq 64)); adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 15; ok "تلقائي: ملف ببصمة غلط ⇒ ما بيتثبّتش" '[ "$(code)" = 1 ]'
adb shell am force-stop $P; man 2 $H; adb shell am start -W -n $P/.MainActivity >/dev/null; until2 40 || adb logcat -d -s SMPhone:* AndroidRuntime:E | tail -25 | cut -c1-250; ok "تلقائي: فتح التطبيق ⇒ اتحدّث لوحده من غير ولا ضغطة" '[ "$(code)" = 2 ]'; sleep 3; ok "إشعار «تم التحديث»" 'adb shell dumpsys notification --noredact | grep -q "تم تحديث التطبيق"'
W2=$(adb shell run-as $P cat files/keep.txt); ok "تلقائي: البيانات زي ما هي" '[ -n "$W1" ] && [ "$W1" = "$W2" ]'
touch /tmp/srv/slow; old; ok "رجوع للقديم للتجربة" '[ "$(code)" = 1 ]'; adb shell am start -W -n $P/.MainActivity >/dev/null; for i in 1 2 3; do adb shell input tap 160 500; done; sleep 35; ok "المستخدم بيشتغل ⇒ ما بيقفلش عليه" '[ "$(code)" = 1 ] && adb shell pidof $P >/dev/null'
ok "الملف نزل ومستني" 'adb shell run-as $P ls cache | grep -q update.apk'; adb shell input keyevent 3; sleep 4; ok "خرج من التطبيق ⇒ لسه ما اتثبّتش على طول" '[ "$(code)" = 1 ]'; adb shell cmd jobscheduler run -f $P 33; until2 30; ok "بعد الخروج بمدة ⇒ اتحدّث لوحده" '[ "$(code)" = 2 ]'
old; adb shell am start -W -n $P/.MainActivity >/dev/null; for i in 1 2 3; do adb shell input tap 160 500; done; tap "تثبيت الآن"; until2 30; ok "(0.1.9) بيشتغل ⇒ «التحديث جاهز» ⇒ تثبيت الآن" '[ "$(code)" = 2 ]'
old; adb shell am start -W -n $P/.MainActivity >/dev/null; for i in 1 2 3; do adb shell input tap 160 500; done; tap "لاحقاً"; sleep 3; ok "(0.1.9) لاحقاً ⇒ ما بيقفلش" '[ "$(code)" = 1 ]'; adb shell input keyevent 3; adb shell cmd jobscheduler cancel $P 33 >/dev/null 2>&1; sleep 28; adb shell am start -W -n $P/.MainActivity >/dev/null; until2 30; ok "(0.1.9) العملية عايشة ورجع بعد مدة ⇒ اتحدّث لوحده" '[ "$(code)" = 2 ]'
rm -f /tmp/srv/slow
# ── (0.1.10) محاولة صامتة سابقة ما ردّتش (زي OPPO) ⇒ يسأل ويفتح شاشة التثبيت العادية ──
old; echo '<map><int name="qpend" value="1" /></map>' > /tmp/dev.xml; adb shell "run-as $P sh -c 'cat > shared_prefs/dev.xml'" < /tmp/dev.xml; adb shell run-as $P cat shared_prefs/dev.xml; adb logcat -c; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 20; ok "(0.1.10) محاولة صامتة معلّقة ⇒ ما بيكررهاش" '[ "$(code)" = 1 ] && ! adb logcat -d -s SMPhone:I | grep -q "upd put r=true"'
tap "تحديث الآن"; for i in $(seq 1 20); do adb logcat -d -s SMPhone:I | grep -q "upd view" && break; sleep 2; done; sleep 3; tap "Cancel|CANCEL|إلغاء"; sleep 6; ok "(0.1.10) لغى من شاشة أندرويد ⇒ رسالة بالسبب والبديل" 'U=$(ui); echo "$U" | grep -q "لم يكتمل التحديث" && echo "$U" | grep -q "تنزيل من المتصفح"'
# ── المستخدم قفل التلقائي ⇒ الطريقة القديمة بالسؤال ──
old; adb shell am start -W -a android.intent.action.APPLICATION_PREFERENCES -p $P >/dev/null; tap "تحديث التطبيق تلقائياً"; sleep 1; ok "قفل التحديث التلقائي اتحفظ" 'adb shell run-as $P cat shared_prefs/dev.xml | grep "autoupd" | grep -q false'
adb shell am force-stop $P; man 2 $(printf 'a%.0s' $(seq 64)); adb shell am start -W -n $P/.MainActivity >/dev/null; tap "تحديث الآن|تحديث الآن" ; sleep 12; ok "(0.1.9) الفشل ظاهر بسببه ومعاه بديل المتصفح" 'U=$(ui); echo "$U" | grep -q "لم يكتمل التحديث" && echo "$U" | grep -q "تنزيل من المتصفح"'; ok "ملف ببصمة غلط ⇒ ما بيتثبّتش" '[ "$(code)" = 1 ] && [ -z "$(ui | grep -iE "Do you want to update")" ]'
adb shell am force-stop $P; man 2 $H; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 5; ok "إشعار بوجود تحديث" 'adb shell dumpsys notification --noredact | grep -q "يوجد تحديث"'
adb exec-out screencap -p > upd1.png; tap "تحديث الآن"; sleep 6; tap "Update|UPDATE|Install|تحديث"; for i in $(seq 1 20); do [ "$(code)" = 2 ] && break; sleep 2; done; ok "اتثبّت فوق القديم (النسخة $(code))" '[ "$(code)" = 2 ]'
W2=$(adb shell run-as $P cat files/keep.txt); ok "بيانات التطبيق فضلت زي ما هي" '[ -n "$W1" ] && [ "$W1" = "$W2" ]'
adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 6; ok "بعد التحديث التطبيق بيفتح ومن غير طلب تاني" 'adb shell pidof $P >/dev/null && [ -z "$(ui | grep "تحديث الآن")" ]'
[ $bad = 0 ] || cat /tmp/srv.log; exit $bad

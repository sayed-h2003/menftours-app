// (0.1.11) «دخول البنك» على أندرويد حقيقي مع تطبيق بنك وهمي: حفظ مشفّر · بصمة/رقم · ملء تلقائي · كيبورد احتياطي · تطبيق تاني ممنوع
import { execSync } from 'node:child_process';
const P = 'com.menftours.smartphone', B = 'com.test.fakebank', x = (c) => { try { return execSync(c, { encoding: 'utf8', maxBuffer: 5e7 }); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } }, sh = (c) => x('adb shell ' + JSON.stringify(c)), zz = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ui = () => { sh('uiautomator dump /sdcard/u.xml'); return sh('cat /sdcard/u.xml'); };
const texts = () => [...ui().matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(' ¦ ').slice(0, 700), ok = (n, p, i) => { console.log((p ? '  ✔ ' : '  ✖ ') + n + (p ? '' : ' ' + JSON.stringify(i === undefined ? texts() : i).slice(0, 900))); if (!p) bad++; };
const until = async (f, s = 15) => { for (const e = Date.now() + s * 1000; Date.now() < e;) { const r = await f(); if (r) return r; await zz(400); } return null; };
const box = (re, u = ui()) => { const m = u.match(new RegExp('<node[^>]*(?:text|content-desc|hint)="' + re + '"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"')); return m && [(+m[1] + +m[3]) >> 1, (+m[2] + +m[4]) >> 1]; };
const see = (re, s) => until(() => new RegExp(re).test(ui()), s), tap = async (re, s = 15) => { const b = await until(() => box(re), s); if (b) { sh(`input tap ${b[0]} ${b[1]}`); await zz(900); } return !!b; };
const type = async (re, v) => { const b = await tap(re); sh(`input text ${v}`); await zz(400); return b; }, back = () => sh('input keyevent 4');
const pin = async () => { const r = await until(() => /ConfirmDeviceCredential|BiometricPrompt|ConfirmLock|credential|lockPassword|password_entry/i.test(ui() + sh('dumpsys window | grep -E "mCurrentFocus|BiometricPrompt"')), 12); await zz(700); sh('input text 1234'); sh('input keyevent 66'); await zz(1800); return !!r; };
const hash = (s) => { let h = 0; for (const c of s) h = (Math.imul(31, h) + c.charCodeAt(0)) | 0; return (h >>> 0).toString(16); };
const PW = 'Zq9TopSecret', PW2 = 'Kx7OtherPass';
console.log('▶ دخول البنك');
x('adb install -r test-bank.apk'); sh('locksettings set-pin 1234'); sh('pm clear ' + P); sh(`pm grant ${P} android.permission.POST_NOTIFICATIONS`); sh(`settings put secure show_ime_with_hard_keyboard 1`); x('adb logcat -c');
const open = async () => { sh(`am force-stop ${P}`); sh(`am start -W -n ${P}/.About`); await zz(1200); return tap('🏦 دخول البنك'); };
try {
  ok('زرار في «حول التطبيق»', await open()); ok('بيطلب تأكيد الهوية قبل ما يفتح', await pin());
  // FLAG_SECURE ما بيمنعش uiautomator من قراءة النصوص، بس بيمنع الصورة
  ok('الشاشة فتحت بعد التأكيد', await see('إضافة شركة')); const win = sh('dumpsys window windows').split('Window #').find((w) => w.includes(P + '/' + P + '.Bank')) || ''; ok('تصوير الشاشة ممنوع', /SECURE/.test(win), win.slice(0, 400));
  const add = async (n, u, p) => { await tap('➕ إضافة شركة'); await type('اسم الشركة', n); await type('اسم المستخدم', u); await type('كلمة المرور', p); if (!box('حفظ')) back(); return tap('حفظ'); };
  ok('إضافة شركة أولى', await add('Alfa', 'alfauser', PW) && await see('text="Alfa"')); ok('إضافة شركة تانية', await add('Beta', 'betauser', PW2) && await see('text="Beta"'));
  ok('كلمة السر مش ظاهرة في الشاشة', !ui().includes(PW)); const f = sh(`run-as ${P} cat shared_prefs/bl.xml`); ok('الملف مشفّر (لا يوزر ولا كلمة سر ولا اسم)', f.includes('name="d"') && !/alfauser|betauser|Alfa|Zq9|Kx7/.test(f), f.length);
  ok('اختيار تطبيق البنك', await tap('تطبيق البنك: لم يُحدَّد') && await tap('🏦 BM Online TEST') && await see('تطبيق البنك: BM Online TEST'));
  sh(`settings put secure autofill_service ${P}/${P}.Fill`); await zz(1500); await open(); await pin(); ok('الملء التلقائي مفعّل ظاهر', await see('✅ الملء التلقائي مفعّل'));
  ok('اختيار الشركة بيفتح تطبيق البنك', await tap('Beta') && await see('LOGIN')); await zz(1500);
  const st = async () => { if (!box('SHOW')) { back(); await zz(800); } await tap('SHOW'); await zz(500); return (ui().match(/text="state:([^"]*)"/) || [])[1]; };
  await tap('UserBox'); ok('اقتراح باسم الشركة', await see('🏦 Beta')); await tap('🏦 Beta'); let s = await st(); ok('الخانتين اتملوا صح، ومن غير ضغطة دخول', s === `betauser|${hash(PW2)}|0`, s);
  console.log('▶ فتح البنك من غير اختيار شركة'); sh(`am force-stop ${B}`); sh(`am force-stop ${P}`); sh(`am start -W -n ${B}/.Main`); await zz(1500); await tap('UserBox'); ok('«اختر الشركة…» من غير أي بيانات', await see('🏦 اختر الشركة…') && !/Alfa|Beta/.test(ui())); await tap('🏦 اختر الشركة…'); ok('بيطلب تأكيد الهوية', await pin()); ok('قايمة الشركات بس', await see('text="Alfa"') && !/إضافة شركة|تعديل/.test(ui())); await tap('Alfa'); await see('LOGIN'); await zz(800); if (/🏦 Alfa/.test(ui())) await tap('🏦 Alfa'); s = await st(); ok('اتملا بالشركة المختارة', s === `alfauser|${hash(PW)}|0`, s);
  console.log('▶ تطبيق تاني'); sh(`am force-stop ${P}`); const log0 = x('adb logcat -d -s SMPhone:I').split('fill n=').length; await open(); await pin(); await tap('تطبيق البنك: .*'); const L = ui().match(/text="(Settings|Chrome|Contacts|Clock)"/); await tap(L ? L[1] : 'Settings'); await see('إضافة شركة');
  sh(`am force-stop ${B}`); sh(`am start -W -n ${B}/.Main`); await zz(1500); await tap('UserBox'); await zz(3000); ok('مش التطبيق المختار ⇒ ولا اقتراح', !/🏦/.test(ui()) && x('adb logcat -d -s SMPhone:I').split('fill n=').length === log0);
  console.log('▶ الكيبورد الاحتياطي'); sh('settings put secure autofill_service null'); sh(`ime enable ${P}/.Keys`); const im0 = sh('settings get secure default_input_method').trim(); sh(`ime set ${P}/.Keys`); sh(`am force-stop ${B}`); sh(`am start -W -n ${B}/.Main`); await zz(1200); await tap('UserBox'); ok('تطبيق غير المختار ⇒ مفيش زراير', await see('هذا الكيبورد لتطبيق البنك فقط') && !box('كلمة المرور')); sh(`ime set ${im0}`);
  await open(); await pin(); await tap('تطبيق البنك: .*'); await tap('🏦 BM Online TEST'); await see('تطبيق البنك: BM Online TEST'); sh(`ime set ${P}/.Keys`); await tap('Alfa'); await see('LOGIN'); await zz(800); await tap('UserBox'); ok('زرارين باسم الشركة', await see('🏦 Alfa')); await tap('اسم المستخدم'); await tap('PassBox'); await tap('كلمة المرور'); s = await st(); ok('الكيبورد كتب الخانتين', s === `alfauser|${hash(PW)}|0`, s); sh(`ime set ${im0}`);
  console.log('▶ حذف + السجل'); await open(); await pin(); await tap('تعديل Beta'); ok('التعديل ما بيعرضش كلمة السر', await see('اتركها فارغة') && !ui().includes(PW2)); if (!box('حذف')) back(); await tap('حذف'); await see('حذف Beta؟'); await tap('حذف'); await zz(1200); ok('اتحذفت والتانية فاضلة', !/text="Beta"/.test(ui()) && /text="Alfa"/.test(ui()));
  const lg = x('adb logcat -d'); ok('ولا كلمة سر في السجل', !lg.split('\n').some((z) => (z.includes(PW) || z.includes(PW2)) && !/input text|adbd|cmd/i.test(z))); ok('التطبيق ما وقعش', !/FATAL EXCEPTION/.test(x('adb logcat -d -s AndroidRuntime:E')), x('adb logcat -d -s AndroidRuntime:E').slice(0, 900));
} catch (e) { ok('الاختبار كمل', false, String(e.stack || e)); }
sh('locksettings clear --old 1234'); process.exit(bad ? 1 : 0);

package com.menftours.smartphone;

import android.app.*; import android.content.*; import android.content.pm.*; import android.graphics.drawable.Icon; import android.net.Uri; import android.os.*; import android.provider.Settings; import android.security.keystore.*; import android.text.InputType; import android.view.*; import android.view.inputmethod.*; import android.widget.*;
import java.util.*;

/** (0.1.11) «دخول البنك»: اختار الشركة ⇒ تطبيق البنك يفتح والبيانات جاهزة للملء. بصمة/قفل شاشة في كل فتحة، ومفيش تصوير للشاشة، وكلمة المرور ما بتظهرش بعد الحفظ. */
public class Bank extends Activity {
  static long authed; private boolean asking; private List<Bl.One> all; private float d;

  @Override protected void onCreate(Bundle b) { super.onCreate(b); getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE); d = getResources().getDisplayMetrics().density; asking = b != null && b.getBoolean("asking"); if (!asking) gate(); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putBoolean("asking", asking); }
  @Override protected void onStop() { super.onStop(); if (!asking && !isChangingConfigurations()) finish(); }

  private void gate() {
    KeyguardManager k = getSystemService(KeyguardManager.class);
    if (!k.isDeviceSecure()) { Msg.show(this, "قفل الشاشة مطلوب", "فعّل بصمة أو رقماً سرياً لقفل شاشة الموبايل أولاً، لحماية بيانات دخول البنك.", null, "فتح الإعدادات", "رجوع", false, (y, x) -> { if (y) go(new Intent(Settings.ACTION_SECURITY_SETTINGS)); finish(); }); return; }
    if (authed > 0 && SystemClock.elapsedRealtime() - authed < 60_000L) { load(); return; }
    asking = true; startActivityForResult(k.createConfirmDeviceCredentialIntent("دخول البنك", "أكّد هويتك لفتح بيانات الدخول"), 1);
  }
  @Override protected void onActivityResult(int q, int r, Intent i) { super.onActivityResult(q, r, i); asking = false; if (q == 4) { all = null; gate(); return; } if (q == 3) { if (r == RESULT_OK) { authed = SystemClock.elapsedRealtime(); all = save2; store(); } else load(); save2 = null; return; } if (q != 1) return; if (r != RESULT_OK) { finish(); return; } authed = SystemClock.elapsedRealtime(); load(); }
  private void load() {
    try { all = Bl.all(this); draw(); }
    catch (UserNotAuthenticatedException e) { authed = 0; gate(); }
    catch (KeyPermanentlyInvalidatedException e) { Bl.wipe(this); all = new ArrayList<>(); draw(); Msg.show(this, "أعد إدخال البيانات", "تغيّر قفل شاشة الموبايل، فألغى أندرويد مفتاح التشفير. أضف بيانات الشركات مرة أخرى.", null, "موافق", null, false, (y, x) -> { }); }
    catch (Exception e) { android.util.Log.w("SMPhone", "bl " + e.getClass().getSimpleName()); Msg.show(this, "تعذّر فتح البيانات", "أغلق الشاشة ثم حاول مرة أخرى.", null, "موافق", null, true, (y, x) -> finish()); }
  }

  private void draw() {
    int p = (int) (18 * d); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); l.setBackgroundColor(0xffffffff); l.setPadding(p, p, p, p);
    text(l, "🏦 دخول البنك", 21, 0xff1e3d59, true); text(l, all.isEmpty() ? "أضف بيانات كل شركة مرة واحدة. تُحفظ مشفّرة على هذا الموبايل فقط." : Bl.auto(this) ? "اختر الشركة، ثم المس خانة اسم المستخدم في تطبيق البنك: تُكتب البيانات ويتم الدخول تلقائياً." : "اختر الشركة، ثم المس خانة اسم المستخدم في تطبيق البنك واضغط «املأ البيانات».", 14, 0xff475569, false);
    for (Bl.One o : all) { LinearLayout r = new LinearLayout(this); r.addView(btn(o.n, () -> choose(o)), new LinearLayout.LayoutParams(0, -2, 1)); Button e = btn("تعديل", () -> edit(o)); e.setContentDescription("تعديل " + o.n); r.addView(e, new LinearLayout.LayoutParams(-2, -2)); l.addView(r); }
    {
      l.addView(btn("➕ إضافة شركة", () -> edit(null))); text(l, "الإعداد", 16, 0xff1e3d59, true); String a = Bl.app(this); l.addView(btn("تطبيق البنك: " + (a.isEmpty() ? "لم يُحدَّد" : name(a)), () -> apps(null)));
boolean on = enabled(); l.addView(btn(on ? "✅ كيبورد دخول البنك مفعّل" : "تفعيل كيبورد دخول البنك", this::enable)); text(l, "يعمل في تطبيق البنك فقط، ويرجع الكيبورد العادي وحده بعد كتابة كلمة المرور. الملء التلقائي في باقي التطبيقات لا يتغيّر.", 12.5f, 0xff475569, false);
      boolean au = Bl.auto(this); l.addView(btn("الدخول التلقائي بعد اختيار الشركة: " + (au ? "✅ مفعّل" : "متوقف"), () -> { Bl.p(this).edit().putBoolean("auto", !au).commit(); draw(); })); text(l, "محاولة دخول واحدة فقط لكل اختيار، بدون إعادة. إذا بدأت بخانة كلمة المرور تُكتب فقط، وتضغط «دخول» بنفسك بعد التأكد من اسم المستخدم.", 12.5f, 0xff475569, false);
      l.addView(btn("اختصار على الشاشة الرئيسية", this::pin));
      reading(l);
    }
    ScrollView s = new ScrollView(this); s.setFillViewport(true); s.addView(l); setContentView(s);
  }
  @Override protected void onResume() { super.onResume(); if (all != null) draw(); }   // الرجوع من الإعدادات ⇒ الحالة الجديدة

  private boolean enabled() { for (InputMethodInfo i : getSystemService(InputMethodManager.class).getEnabledInputMethodList()) if (i.getPackageName().equals(getPackageName())) return true; return false; }
  private boolean current() { try { String v = Settings.Secure.getString(getContentResolver(), Settings.Secure.DEFAULT_INPUT_METHOD); return v != null && v.startsWith(getPackageName() + "/"); } catch (Exception e) { return false; } }
  private void enable() { asking = true; try { startActivityForResult(new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS), 4); } catch (Exception e) { asking = false; say("افتح إعدادات الموبايل، ثم «الكيبورد»، وفعّل Smart Manager"); } }
  /** قايمة الكيبوردات بتاعة أندرويد بتقفل ⇒ لو اختار بتاعنا نكمّل على تطبيق البنك */
  private Bl.One wait4; @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (!f || wait4 == null) return; Bl.One o = wait4; wait4 = null; getWindow().getDecorView().postDelayed(() -> { if (isFinishing()) return; if (current()) launch(o); else say("اختر «Smart Manager — دخول البنك» من قائمة الكيبوردات"); }, 350); }
  private void choose(Bl.One o) {
    String a = Bl.app(this); if (a.isEmpty()) { apps(() -> choose(o)); return; }
    if (!enabled()) { Msg.show(this, "فعّل كيبورد دخول البنك", "خطوة لمرة واحدة: شغّل «Smart Manager — دخول البنك» من القائمة. أندرويد يعرض تحذيراً عاماً يظهر مع أي كيبورد جديد. هذا الكيبورد لا يسجّل ما تكتبه، ويعمل في تطبيق البنك فقط.", null, "تفعيل", "إلغاء", true, (y, x) -> { if (y) enable(); }); return; }
    if (!current()) { wait4 = o; getSystemService(InputMethodManager.class).showInputMethodPicker(); return; }
    launch(o);
  }
  private void launch(Bl.One o) {
    String a = Bl.app(this); Intent i = getPackageManager().getLaunchIntentForPackage(a); if (i == null || !Bl.ours(this, a)) { Msg.show(this, "تطبيق البنك تغيّر", "التطبيق المختار غير موجود أو توقيعه مختلف. حدّده مرة أخرى بعد التأكد أنه من متجر Google Play.", null, "تحديد التطبيق", "إلغاء", true, (y, x) -> { if (y) apps(() -> choose(o)); }); return; }
    Bl.pick(o, Bl.auto(this)); startActivity(i); finish();
  }
  /** تطبيقات الموبايل، واللي شكلها بنك مصر الأول */
  private void apps(Runnable then) {
    PackageManager m = getPackageManager(); List<String[]> l = new ArrayList<>(); for (ResolveInfo r : m.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) { String k = r.activityInfo.packageName, n = String.valueOf(r.loadLabel(m)); if (!k.equals(getPackageName())) l.add(new String[]{(k + " " + n).toLowerCase(Locale.ROOT).matches("(?s).*(banquemisr|banque misr|bm online|بنك مصر).*") ? "0" : "1", n, k}); }
    l.sort((a, b) -> (a[0] + a[1]).compareToIgnoreCase(b[0] + b[1])); String[] t = new String[l.size()]; for (int i = 0; i < t.length; i++) t[i] = (l.get(i)[0].equals("0") ? "🏦 " : "") + l.get(i)[1];
    new AlertDialog.Builder(this).setTitle("اختر تطبيق البنك").setItems(t, (g, i) -> { Bl.app(this, l.get(i)[2]); Read.sync(); draw(); if (then != null) then.run(); }).setNegativeButton("إلغاء", null).show();
  }
  /** (0.1.13 تجريبي) قراءة كشف الحساب بإذن «إمكانية الوصول»: التفعيل والإيقاف والشرح بس، والقراءة نفسها في Read */
  private void reading(LinearLayout l) {
    boolean on = Read.on(this); text(l, "📖 قراءة كشف الحساب (تجريبي)", 16, 0xff1e3d59, true); text(l, on ? "✅ إذن القراءة مفعّل" : "إذن القراءة متوقف", 14, on ? 0xff166534 : 0xff475569, true);
    text(l, "افتح كشف الحساب في تطبيق البنك بنفسك، وقف عند أول معاملة واضغط «📖 اقرأ الكشف كله». يمرّر التطبيق الكشف إلى آخره ثم يفتح المراجعة وحده، ومنها «إرسال للبرنامج». المس الشاشة في أي وقت لإيقافه. لا يضغط التطبيق على أي زر في تطبيق البنك ولا يجري أي تحويل.", 12.5f, 0xff475569, false);
    if (!on) {
      l.addView(btn("تفعيل قراءة كشف الحساب", () -> { if (Bl.app(this).isEmpty()) { apps(this::allow); return; } allow(); }));
      if (Build.VERSION.SDK_INT >= 33) { text(l, "إذا منعك الموبايل برسالة «إعداد مقيّد»: افتح معلومات التطبيق ⇐ ⋮ ⇐ السماح بالإعدادات المقيّدة، ثم حاول التفعيل مرة أخرى.", 12.5f, 0xff475569, false); l.addView(btn("معلومات التطبيق", () -> away(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))))); }
    } else l.addView(btn("إيقاف الإذن", () -> stopRead(10)));
    text(l, "⚠ إذا رفض تطبيق البنك العمل والإذن مفعّل، أوقف الإذن.", 13, 0xffb45309, true);
  }
  private void allow() { Msg.show(this, "إذن إمكانية الوصول", "يتيح هذا الإذن قراءة النصوص الظاهرة في تطبيق البنك الذي اخترته فقط، وتمرير كشف الحساب عندما تضغط زر القراءة فقط. لا يُضغط أي زر في تطبيق البنك، ولا تُقرأ كلمة المرور ولا خانات الكتابة. في الشاشة التالية اختر «Smart Manager — قراءة كشف الحساب» وفعّله. يعرض أندرويد تحذيراً عاماً لأن الإذن قوي، ويمكنك إيقافه من هنا في أي وقت.", null, "فتح الإعدادات", "إلغاء", false, (y, x) -> { if (y) away(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); }); }
  private void away(Intent i) { asking = true; try { startActivityForResult(i, 4); } catch (Exception e) { asking = false; say("افتحها من إعدادات الموبايل"); } }
  /** disableSelf من الخدمة نفسها. الخدمة ممكن تكون لسه بترجع بعد انقطاع لحظي ⇒ نجرّب شوية وبعدها نفتح الإعدادات */
  private void stopRead(int left) { View v = getWindow().getDecorView(); if (Read.me != null) { Read.me.disableSelf(); v.postDelayed(() -> { if (!isFinishing()) draw(); }, 700); } else if (!Read.on(this)) draw(); else if (left > 0) v.postDelayed(() -> { if (!isFinishing()) stopRead(left - 1); }, 300); else away(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); }
  private void edit(Bl.One o) {
    int p = (int) (20 * d); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); l.setPadding(p, p / 2, p, 0);
    EditText n = in(l, "اسم الشركة", o == null ? "" : o.n, 0), u = in(l, "اسم المستخدم", o == null ? "" : o.u, InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS), w = in(l, o == null ? "كلمة المرور" : "كلمة المرور (اتركها فارغة للإبقاء عليها)", "", InputType.TYPE_TEXT_VARIATION_PASSWORD);
    AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(o == null ? "إضافة شركة" : "تعديل " + o.n).setView(l).setPositiveButton("حفظ", null).setNegativeButton("إلغاء", null); if (o != null) b.setNeutralButton("حذف", (g, i) -> Msg.show(this, "حذف " + o.n + "؟", "تُحذف بيانات دخولها من هذا الموبايل.", null, "حذف", "إلغاء", true, (y, x) -> { if (y) { all.remove(o); store(); } }));
    AlertDialog g = b.create(); g.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE); g.show();
    g.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
      String a = n.getText().toString().trim(), c = u.getText().toString().trim(), z = w.getText().toString(); if (z.isEmpty() && o != null) z = o.p; if (a.isEmpty() || c.isEmpty() || z.isEmpty()) { say("أكمل البيانات الثلاثة"); return; }
      Bl.One k = new Bl.One(a, c, z); if (o == null) all.add(k); else all.set(all.indexOf(o), k); g.dismiss(); store();
    });
  }
  private void store() { try { Bl.save(this, all); draw(); say("تم الحفظ"); } catch (UserNotAuthenticatedException e) { authed = 0; save2 = all; asking = true; startActivityForResult(getSystemService(KeyguardManager.class).createConfirmDeviceCredentialIntent("دخول البنك", "أكّد هويتك لحفظ البيانات"), 3); } catch (KeyPermanentlyInvalidatedException e) { Bl.wipe(this); try { Bl.save(this, all); draw(); say("تم الحفظ"); } catch (Exception x) { say("لم تُحفظ البيانات، حاول مرة أخرى"); } } catch (Exception e) { say("لم تُحفظ البيانات، حاول مرة أخرى"); } }
  private List<Bl.One> save2;
  private void pin() { ShortcutManager m = getSystemService(ShortcutManager.class); if (m.isRequestPinShortcutSupported()) m.requestPinShortcut(new ShortcutInfo.Builder(this, "bank").setShortLabel("دخول البنك").setIcon(Icon.createWithResource(this, R.mipmap.ic)).setIntent(new Intent(Intent.ACTION_VIEW).setClass(this, Bank.class)).build(), null); else say("اضغط مطوّلاً على أيقونة التطبيق ثم اسحب «دخول البنك» إلى الشاشة"); }

  private String name(String k) { try { PackageManager m = getPackageManager(); return String.valueOf(m.getApplicationLabel(m.getApplicationInfo(k, 0))); } catch (Exception e) { return "غير مثبّت"; } }
  private void go(Intent i) { try { startActivity(i); } catch (Exception e) { say("افتحها من إعدادات الموبايل"); } }
  private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }
  private EditText in(LinearLayout l, String h, String v, int t) { TextView c = text(l, h, 14, 0xff334155, false); EditText e = new EditText(this); e.setInputType(InputType.TYPE_CLASS_TEXT | t); e.setText(v); e.setSingleLine(true); e.setContentDescription(h); e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO); e.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_ACTION_NEXT); e.setMinHeight((int) (48 * d)); l.addView(e); return e; }
  private Button btn(String t, Runnable go) { Button b = new Button(this); b.setText(t); b.setAllCaps(false); b.setTextSize(16); b.setMinHeight((int) (52 * d)); b.setOnClickListener(v -> go.run()); return b; }
  private TextView text(LinearLayout l, String t, float sp, int c, boolean bold) { TextView v = new TextView(this); v.setText(t); v.setTextSize(sp); v.setTextColor(c); v.setPadding(0, (int) (10 * d), 0, (int) (4 * d)); if (bold) v.setTypeface(null, android.graphics.Typeface.BOLD); l.addView(v); return v; }
}

package com.menftours.smartphone;

import android.app.Activity; import android.app.DownloadManager; import android.content.*; import android.net.Uri; import android.os.*; import android.util.Log; import android.view.*; import android.webkit.*; import android.widget.*;
import androidx.webkit.*;
import org.json.*; import java.io.*; import java.net.*; import java.util.*; import java.util.concurrent.*;

/** شاشة مسار ومنصة التأشيرات جوه التطبيق (0.1.5): نفس «سكربت الموظفين» من غير متصفح ولا Tampermonkey. المستخدم بيدخل بنفسه، والمزامنة شغالة والشاشة مفتوحة بس.
 *  السكربت جاي من البرنامج (موقعه بس)، والمفتاح بيتخزّن هنا وما بيوصلش لصفحة مسار: بيتبدّل وقت الطلب، ولدوال مسار/التأشيرات بس. */
public class Masar extends Activity {
  static final String MZ = "masar.nusuk.sa", VS = "visa.mofa.gov.sa"; static final Set<String> ORG = new HashSet<>(Arrays.asList("https://" + MZ, "https://" + VS));
  static final ExecutorService EX = Executors.newFixedThreadPool(4); static final Object LK = new Object();
  WebView w; TextView t, cb; ValueCallback<Uri[]> pick;

  static SharedPreferences p(Context c) { return c.getSharedPreferences("masar", 0); }
  static boolean has(Context c) { return p(c).getString("key", "").matches("[a-f0-9]{64}") && core(c).exists(); }
  static File core(Context c) { return new File(c.getFilesDir(), "mz_core.js"); }
  static File gm(Context c) { File d = new File(c.getFilesDir(), "mz_gm"); d.mkdirs(); return d; }
  static boolean sbOk(String u) { return u.matches("https://[a-z0-9]{8,40}\\.supabase\\.co") || BuildConfig.DEBUG && u.startsWith("http://127.0.0.1:"); }
  /** من البرنامج بس: {core, sb, key?} */
  static boolean set(Context c, JSONObject m) throws Exception {
    String s = m.optString("core"), sb = m.optString("sb"), k = m.optString("key"); if (!sbOk(sb) || s.length() < 20000 || s.length() > 900000 || !s.contains("// @namespace    smart-manager-masar")) return false;
    synchronized (LK) { write(core(c), s); } SharedPreferences.Editor e = p(c).edit().putString("sb", sb); if (k.matches("[a-f0-9]{64}")) e.putString("key", k); JSONArray g = m.optJSONArray("ags"); if (g != null) e.putString("ags", ags(g).toString()); e.apply(); return has(c);
  }
  /** (0.1.14) قايمة الوكلاء من البرنامج: [{c: كود، n: اسم، u: رابط الدخول}] */
  static JSONArray ags(JSONArray g) throws JSONException {
    JSONArray o = new JSONArray(); for (int i = 0; i < g.length() && o.length() < 40; i++) { JSONObject x = g.optJSONObject(i); if (x == null) continue; String k = x.optString("c"), n = x.optString("n"), u = x.optString("u");
      if (!k.matches("[A-Za-z0-9_-]{1,40}") || n.trim().isEmpty() || n.length() > 120) continue; o.put(new JSONObject().put("c", k).put("n", n.trim()).put("u", u.startsWith("https://" + MZ + "/") && u.length() < 300 ? u : "https://" + MZ + "/pub/login")); } return o;
  }
  static JSONArray ags(Context c) { try { return new JSONArray(p(c).getString("ags", "[]")); } catch (JSONException e) { return new JSONArray(); } }
  static JSONObject ag(Context c, String k) { JSONArray g = ags(c); for (int i = 0; i < g.length(); i++) if (g.optJSONObject(i).optString("c").equals(k)) return g.optJSONObject(i); return null; }
  static String cur(Context c) { return p(c).getString("cur", ""); }
  static void open(Context c, String url, String ag) { c.startActivity(new Intent(c, Masar.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).setData(Uri.parse(url)).putExtra("pick", true).putExtra("ag", ag)); }
  static void clear(Context c) { MzKeep.stop(c); Cred.clear(c); synchronized (LK) { p(c).edit().clear().apply(); core(c).delete(); File[] f = gm(c).listFiles(); if (f != null) for (File x : f) x.delete(); } }
  static boolean mine(Uri u) { return "https".equals(u.getScheme()) && (MZ.equals(u.getHost()) || VS.equals(u.getHost())); }
  static void open(Context c, String url) { c.startActivity(new Intent(c, Masar.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).setData(Uri.parse(url))); }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); float d = getResources().getDisplayMetrics().density;
    LinearLayout l = new LinearLayout(this), h = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); h.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); h.setBackgroundColor(0xff0f3d3e); h.setGravity(Gravity.CENTER_VERTICAL);
    btn(h, "مسار", v -> w.loadUrl("https://" + MZ + "/")); btn(h, "التأشيرات", v -> w.loadUrl("https://" + VS + "/visaservices/searchvisa")); btn(h, "تحديث", v -> w.reload()); ab = btn(h, "الوكيل", v -> pick()); ab.setMaxLines(1); ab.setMaxWidth((int) (130 * d)); ab.setEllipsize(android.text.TextUtils.TruncateAt.END); btn(h, "⋮", v -> menu(v)); name();
    t = new TextView(this); t.setTextColor(0xffcbd5e1); t.setTextSize(11); t.setSingleLine(true); t.setGravity(Gravity.CENTER); h.addView(t, new LinearLayout.LayoutParams(0, -2, 1)); btn(h, "البرنامج", v -> startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
    l.addView(h, new LinearLayout.LayoutParams(-1, (int) (44 * d)));
    cb = new TextView(this); cb.setTextColor(0xff0f172a); cb.setBackgroundColor(0xfffde68a); cb.setTextSize(13); cb.setGravity(Gravity.CENTER); cb.setPadding((int) (8 * d), (int) (6 * d), (int) (8 * d), (int) (6 * d)); cb.setVisibility(View.GONE); l.addView(cb, new LinearLayout.LayoutParams(-1, -2));   // شريط «مزامنة كل الشركات» بعرض الشاشة (خانة الحالة في الرأس بتتزنق على الموبايل)
    w = new Live(this); w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); l.addView(w, new LinearLayout.LayoutParams(-1, 0, 1)); setContentView(l);
    WebSettings s = w.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false); s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) { toast("حدّث «Android System WebView» من متجر جوجل ثم أعد المحاولة"); finish(); return; }
    WebViewCompat.addWebMessageListener(w, "SMMasar", ORG, (v, m, src, main, rp) -> { if (main && ORG.contains(src.getScheme() + "://" + src.getAuthority())) onMsg(m.getData(), rp, MZ.equals(src.getHost())); });
    w.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl(); String z = u.getScheme(), o = String.valueOf(u.getHost()); if (!r.isForMainFrame() || "about".equals(z) || "blob".equals(z) || "https".equals(z) && o.endsWith(".sa")) return false;
        try { if ("https".equals(z) || "http".equals(z) || "tel".equals(z) || "mailto".equals(z)) startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { /* مفيش تطبيق */ } return true;
      }
      @Override public void doUpdateVisitedHistory(WebView v, String u, boolean r) { if (u != null && mine(Uri.parse(u))) view(u); }
      @Override public void onPageFinished(WebView v, String u) { t.setText(String.valueOf(Uri.parse(u).getHost())); chSay(); if (ch != null) chSay(); if (wipe && MZ.equals(Uri.parse(u).getHost())) { wipe(); return; } if (mine(Uri.parse(u))) inject(Uri.parse(u).getHost()); }
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return BuildConfig.DEBUG ? fake(r) : null; }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail g) { recreate(); return true; }
    });
    w.setWebChromeClient(new Msg.Chrome(this, "موقع مسار") {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams q) { if (pick != null) pick.onReceiveValue(null); pick = cb; try { Intent i = q.createIntent(); if (q.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); startActivityForResult(i, 7); } catch (Exception e) { pick = null; return false; } return true; }
      @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); }
    });
    w.setDownloadListener((u, ua, cd, mt, len) -> { if (!u.startsWith("https:")) return; try { DownloadManager.Request r = new DownloadManager.Request(Uri.parse(u)); String k = android.webkit.CookieManager.getInstance().getCookie(u); if (k != null) r.addRequestHeader("Cookie", k); r.addRequestHeader("User-Agent", ua); r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED); r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, URLUtil.guessFileName(u, cd, mt)); ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r); toast("جارٍ التنزيل…"); } catch (Exception e) { toast("تعذّر التنزيل"); } });
    if (b == null || w.restoreState(b) == null) go(getIntent());
  }
  TextView btn(LinearLayout h, String s, View.OnClickListener c) { TextView v = new TextView(this); float d = getResources().getDisplayMetrics().density; v.setText(s); v.setContentDescription(s); v.setTextColor(0xffffffff); v.setTextSize(13); v.setGravity(Gravity.CENTER); v.setPadding((int) (10 * d), 0, (int) (10 * d), 0); v.setOnClickListener(c); h.addView(v, new LinearLayout.LayoutParams(-2, -1)); return v; }
  // ── (0.1.14) اختيار الوكيل ⇒ صفحة الدخول ببياناته، والكابتشا والدخول على المستخدم ──
  TextView ab; boolean wipe; String to = ""; android.app.AlertDialog ad;
  void name() { JSONObject a = ag(this, cur(this)); if (ab == null) return; ab.setVisibility(ags(this).length() == 0 ? View.GONE : View.VISIBLE); ab.setText(a == null ? "الوكيل ▾" : a.optString("n") + " ▾"); ab.setContentDescription("الوكيل"); }
  void pick() {
    JSONArray g = ags(this); if (g.length() == 0 || isFinishing()) return; if (ad != null) ad.dismiss(); String in = p(this).getString("in", ""); String[] n = new String[g.length()];
    for (int i = 0; i < n.length; i++) { JSONObject a = g.optJSONObject(i); String k = a.optString("c"); n[i] = a.optString("n") + (k.equals(in) ? "\nالحساب المفتوح الآن" : Cred.has(this, k) ? "\nبيانات الدخول محفوظة ✓" : "\nأول مرة: تكتب بيانات الدخول مرة واحدة"); }
    ad = new android.app.AlertDialog.Builder(this).setTitle("اختر الوكيل للمزامنة").setItems(n, (x, i) -> use(g.optJSONObject(i).optString("c"))).setNegativeButton("إلغاء", null).create();
    ad.setOnDismissListener(x -> { if (w.getUrl() == null && !wipe && !isDestroyed()) w.loadUrl("https://" + MZ + "/"); }); ad.show();
  }
  /** نفس الحساب المفتوح ⇒ يكمل زي ما هو · وكيل تاني ⇒ جلسة مسار على الموبايل تتقفل وتتفتح صفحة الدخول ببياناته */
  void use(String k) {
    JSONObject a = ag(this, k); if (a == null) { pick(); return; } boolean same = k.equals(p(this).getString("in", "")); p(this).edit().putString("cur", k).apply(); name(); cu = cp = ""; to = a.optString("u"); String h = w.getUrl(); boolean at = h != null && MZ.equals(Uri.parse(h).getHost());
    if (same) { wipe = false; if (!at || h.matches("(?i)https://[^?#]*/(login|sign-?in)([/?#].*)?")) w.loadUrl(to); return; }
    p(this).edit().remove("in").apply(); wipe = true; home = false; if (!Cred.has(this, k)) toast("اكتب بيانات دخول " + a.optString("n") + " مرة واحدة، ثم اختر «حفظ»"); if (at) wipe(); else { cookies(); w.loadUrl(to); }
  }
  void cookies() {
    android.webkit.CookieManager m = android.webkit.CookieManager.getInstance(); String o = "https://" + MZ, c = null; for (String q : new String[]{"/", "/umrah/", "/pub/"}) { String z = m.getCookie(o + q); if (z != null) c = c == null ? z : c + ";" + z; } if (c == null) return;
    for (String x : c.split(";")) { String n = x.split("=", 2)[0].trim(); if (n.isEmpty()) continue; for (String q : new String[]{"/", "/umrah", "/pub"}) for (String dm : new String[]{"", "; Domain=" + MZ, "; Domain=nusuk.sa"}) m.setCookie(o + q, n + "=; Max-Age=0; Path=" + q + dm + "; Secure"); } m.flush();
  }
  /** بيمسح جلسة مسار من صفحة مسار نفسها (ما عدا إعدادات سكربت المزامنة)، من غير ما يضغط أي زرار */
  void wipe() {
    w.evaluateJavascript("(function(){try{sessionStorage.clear();Object.keys(localStorage).forEach(function(k){if(!/^sm[mp]/.test(k))localStorage.removeItem(k)});return 1}catch(e){return 0}})()", r -> { if (!wipe || isDestroyed() || !"1".equals(r)) return; wipe = false; synced = 0; cookies(); w.loadUrl(to); });   // صفحة خطأ (مفيش نت) ⇒ يتعاد مع «تحديث»
  }
  void go(Intent i) {
    if (i != null && i.getBooleanExtra("pick", false) && ags(this).length() > 0) { name(); String k = String.valueOf(i.getStringExtra("ag")); i.removeExtra("pick"); if (ag(this, k) != null) use(k); else pick(); return; }
    Uri u = i == null ? null : i.getData(); if (u != null && mine(u)) { if (w.getUrl() != null && MZ.equals(u.getHost()) && MZ.equals(Uri.parse(w.getUrl()).getHost()) && u.getPath() != null && u.getPath().length() < 2) return; w.loadUrl(u.toString()); if (w.getUrl() != null && u.getFragment() != null) w.postDelayed(() -> w.reload(), 300); } else w.loadUrl("https://" + MZ + "/"); }   // نفس الصفحة ورابط مهمة جديد (#smp) ⇒ لازم إعادة تحميل
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); go(i); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); w.saveState(b); }
  /** الصفحة بتفضل شغالة والشاشة مقفولة طالما المزامنة في الخلفية مفتوحة */
  static class Live extends WebView { Live(Context c) { super(c); } @Override protected void onWindowVisibilityChanged(int v) { super.onWindowVisibilityChanged(MzKeep.on(getContext()) ? View.VISIBLE : v); } }
  void menu(View v) {
    PopupMenu m = new PopupMenu(this, v); boolean bg = MzKeep.on(this); m.getMenu().add(0, 1, 0, wide() ? "عرض الموبايل" : "عرض سطح المكتب"); m.getMenu().add(0, 2, 0, bg ? "إيقاف المزامنة في الخلفية" : "تشغيل المزامنة في الخلفية"); if (Cred.has(this)) m.getMenu().add(0, 3, 0, "مسح بيانات الدخول المحفوظة"); if (ch != null) m.getMenu().add(0, 4, 0, "⏹ إيقاف مزامنة كل الشركات"); else if (ags(this).length() > 1) m.getMenu().add(0, 4, 0, "🔁 مزامنة كل الشركات");
    m.setOnMenuItemClickListener(i -> {
      if (i.getItemId() == 4) { if (ch != null) chEnd("أُوقفت مزامنة كل الشركات"); else chStart(); return true; }
      if (i.getItemId() == 1) { p(this).edit().putBoolean("wide", !wide()).apply(); w.reload(); } else if (i.getItemId() == 3) { Cred.clear(this); toast("تم مسح بيانات الدخول من الموبايل"); }
      else { p(this).edit().putBoolean("bg", !bg).apply(); if (bg) MzKeep.stop(this); else if (synced > 0) MzKeep.start(this); toast(bg ? "المزامنة ستعمل والشاشة مفتوحة فقط" : "المزامنة ستستمر والشاشة مقفولة بعد تسجيل الدخول"); } return true; }); m.show();
  }
  // ── (0.1.18) مزامنة كل الشركات ورا بعض بطلب المالك 2/1/2027: لكل وكيل بياناته محفوظة ⇒ صفحة دخوله ببياناته (الكابتشا وضغطة الدخول على المستخدم) ⇒ مزامنة كاملة ⇒ الوكيل اللي بعده.
  //    «كاملة» = كل الأنواع المطلوبة من خطة الوكيل (المجموعات + المعتمرين/المحفظة لو مفعّلين) اتسحبت بعد بداية دوره، حسب تقرير الحالة اللي السكربت بيبعته (masar_sync_st).
  JSONArray ch; int ci; long cs; String cneed = "g", cdone = ""; boolean home;
  void chStart() {
    JSONArray g = ags(this), o = new JSONArray(); for (int i = 0; i < g.length(); i++) if (Cred.has(this, g.optJSONObject(i).optString("c"))) o.put(g.optJSONObject(i));
    if (o.length() == 0) { toast("لا توجد بيانات دخول محفوظة لأي وكيل — ادخل كل وكيل مرة واحدة واختر «حفظ»"); return; }
    ch = o; ci = -1; if (!MzKeep.on(this)) p(this).edit().putBoolean("bg", true).apply(); chNext();
  }
  void chNext() {
    if (ch == null) return; if (++ci >= ch.length()) { chEnd("✅ تمت مزامنة كل الشركات (" + ch.length() + ")"); return; }
    String k = ch.optJSONObject(ci).optString("c"); cs = System.currentTimeMillis(); cneed = "g"; cdone = ""; home = false;
    for (String n : new String[]{"smm_last_mut_" + k, "smm_last_kpi_" + k}) try { new File(gm(this), android.util.Base64.encodeToString(n.getBytes("UTF-8"), 11)).delete(); } catch (Exception e) { /* */ }   // مزامنة كاملة: من غير انتظار ميعاد التقرير الطويل
    synced = 0; if (k.equals(p(this).getString("in", ""))) { p(this).edit().putString("cur", k).apply(); name(); w.reload(); } else use(k); chSay(); w.removeCallbacks(chTick); w.postDelayed(chTick, 30000);
  }
  void chEnd(String why) { ch = null; w.removeCallbacks(chTick); w.removeCallbacks(chR); t.setText(why); cb.setText(why); cb.setVisibility(View.VISIBLE); cb.postDelayed(() -> { if (ch == null) cb.setVisibility(View.GONE); }, 15000); toast(why); }
  final Runnable chR = () -> chSay();
  void chSay() { if (ch == null) return; w.removeCallbacks(chR); w.postDelayed(chR, 2000); JSONObject a = ch.optJSONObject(ci); if (a == null) return; cb.setVisibility(View.VISIBLE); cb.setText("🔁 " + (ci + 1) + "/" + ch.length() + " " + a.optString("n") + " · " + (synced == 0 ? "اكتب الكابتشا واضغط دخول" : "⏳ " + chKinds())); }
  String chKinds() { StringBuilder o = new StringBuilder(); for (String k : cneed.split(",")) o.append(k.equals("g") ? "المجموعات" : k.equals("mut") ? "المعتمرين" : "المحفظة").append(("," + cdone + ",").contains("," + k + ",") ? "✓ " : "… "); return o.toString().trim(); }
  /** تقرير الحالة من السكربت: نوع خلص (نجح أو فشل) بعد بداية دور الوكيل ده */
  void chSt(String body) {
    if (ch == null || synced == 0) return;
    try { JSONObject st = new JSONObject(body).getJSONObject("p").getJSONObject("st"); StringBuilder d = new StringBuilder(); boolean all = true;
      for (String k : cneed.split(",")) { JSONObject x = st.optJSONObject(k); long a = x == null ? 0 : Math.max(ms(x.optString("at")), ms(x.optString("ea"))); if (a >= cs - 5000) d.append(d.length() > 0 ? "," : "").append(k); else all = false; }
      cdone = d.toString(); chSay(); if (all) w.postDelayed(this::chNext, 4000);
    } catch (Exception e) { /* شكل غير متوقع ⇒ المهلة */ }
  }
  static long ms(String iso) { try { return java.time.Instant.parse(iso).toEpochMilli(); } catch (Exception e) { return 0; } }
  final Runnable chTick = new Runnable() { @Override public void run() { if (ch == null || isDestroyed()) return; chSay();
    if (synced > 0 && System.currentTimeMillis() - cs > 100 * 60000L) { toast("انتهت مهلة " + ch.optJSONObject(ci).optString("n") + " — ننتقل للتالي"); chNext(); return; }
    w.postDelayed(this, 30000); } };
  volatile long synced; String cu = "", cp = "";
  /** أول اتصال ناجح بعد الدخول: الخلفية تبدأ، والبيانات الجديدة يتعرض حفظها */
  void live(String code, String nm) {
    if (!code.isEmpty() && ags(this).length() > 0) {   // الحساب الحقيقي من رد الخادم (برقم العقد) — مش من الاختيار
      String c0 = cur(this); if (!code.equals(p(this).getString("in", "")) || !code.equals(c0)) { p(this).edit().putString("in", code).putString("cur", ag(this, code) == null ? c0 : code).apply(); name(); if (!c0.isEmpty() && !c0.equals(code)) toast("الحساب المفتوح على مسار هو " + (nm.isEmpty() ? "لوكيل آخر" : "حساب " + nm)); } }
    String sl = ag(this, code) != null ? code : cur(this);
    synced = SystemClock.elapsedRealtime(); MzKeep.ok(this); if (MzKeep.on(this) && !Agent.free(this) && !p(this).getBoolean("bat", false) && hasWindowFocus()) { p(this).edit().putBoolean("bat", true).apply(); try { startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); } catch (Exception e) { /* */ } }   /* مرة واحدة: من غيره أندرويد بينيّم المزامنة */ if (cu.isEmpty()) return; if (BuildConfig.DEBUG) Log.i("SMPhone", "cred offer " + isFinishing() + isDestroyed() + Cred.has(this, sl)); String u = cu, k = cp; cu = cp = ""; if (isFinishing() || isDestroyed() || Cred.same(this, sl, u, k)) return;
    JSONObject sa = ag(this, sl); Msg.show(this, sa == null ? "حفظ بيانات الدخول؟" : "حفظ بيانات دخول " + sa.optString("n") + "؟", "تُحفظ مشفّرة على هذا الموبايل فقط، وتُكتب تلقائياً في المرة القادمة لتكتب الكابتشا فقط.", null, "حفظ", "لا", false, (y, x) -> { if (y) toast(Cred.put(this, sl, u, k) ? "تم الحفظ على الموبايل" : "تعذّر الحفظ"); });
  }
  @Override protected void onDestroy() { MzKeep.stop(this); w.destroy(); super.onDestroy(); }
  @Override public void onBackPressed() { if (w.canGoBack()) w.goBack(); else moveTaskToBack(true); }
  @Override protected void onActivityResult(int q, int r, Intent d) {
    if (q != 7 || pick == null) return; Uri[] o = null; if (r == RESULT_OK && d != null) { if (d.getClipData() != null) { o = new Uri[d.getClipData().getItemCount()]; for (int i = 0; i < o.length; i++) o[i] = d.getClipData().getItemAt(i).getUri(); } else if (d.getData() != null) o = new Uri[]{d.getData()}; } pick.onReceiveValue(o); pick = null;
  }
  /** لمسة أو زرار حقيقي بس = المستخدم بيشتغل (onUserInteraction بيتنادى كمان مع طلب الأذونات عند الفتح) */
  @Override public boolean dispatchTouchEvent(android.view.MotionEvent e) { Update.touched = true; return super.dispatchTouchEvent(e); }
  @Override public boolean dispatchKeyEvent(android.view.KeyEvent e) { if (e.getKeyCode() != android.view.KeyEvent.KEYCODE_BACK) Update.touched = true; return super.dispatchKeyEvent(e); }
  boolean wide() { return p(this).getBoolean("wide", true); }
  void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

  /** عرض سطح المكتب لكل الصفحات ما عدا الدخول (علشان الكابتشا تبقى واضحة) */
  void view(String u) { if (!wide()) return; boolean lg = String.valueOf(u).matches("(?i)https://[^?#]*/(login|sign-?in)([/?#].*)?"); w.evaluateJavascript("(function(l){var m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';document.head.appendChild(m)}var c=l?'width=device-width,initial-scale=1':'width=1200';if(m.content!==c)m.content=c})(" + lg + ")", null); }
  void inject(String host) {
    view(w.getUrl());
    if (MZ.equals(host)) try { w.evaluateJavascript(read(getAssets().open("masarlogin.js")), null); w.evaluateJavascript(read(getAssets().open("masarent.js")), null); } catch (IOException e) { /* تعبئة الدخول إضافة بس */ }
    // وكيل له «جهة» محفوظة ولسه المزامنة ما بدأتش بعد الدخول ⇒ الصفحة الرئيسية مرة واحدة (قايمة الجهات هناك)
    String u0 = String.valueOf(w.getUrl()); if (MZ.equals(host) && !home && synced == 0 && !wipe && !p(this).getString("ent:" + cur(this), "").isEmpty() && !u0.matches("(?i)https://[^?#]*/(login|sign-?in)([/?#].*)?") && !u0.equals("https://" + MZ + "/")) { String at = u0; w.postDelayed(() -> { if (!isDestroyed() && synced == 0 && !home && !wipe && at.equals(w.getUrl())) { home = true; w.loadUrl("https://" + MZ + "/"); } }, 20000); }
    if (!has(this)) { t.setText("افتح «مسار» من البرنامج مرة واحدة لتشغيل المزامنة"); return; }
    try {
      StringBuilder j = new StringBuilder("(function(){if(window.__smMz||!window.SMMasar)return;Object.defineProperty(window,'__smMz',{value:1});(function(__ST,__SB){").append(read(getAssets().open("masarshim.js"))).append("\n");
      if (VS.equals(host)) j.append(read(getAssets().open("html2canvas.min.js"))).append("\n;").append(read(getAssets().open("jspdf.umd.min.js"))).append("\n;");
      synchronized (LK) { j.append(read(new FileInputStream(core(this)))).append("\n})(").append(store()).append(",").append(JSONObject.quote(p(this).getString("sb", ""))).append(")})()"); }
      w.evaluateJavascript(j.toString(), null);
    } catch (Exception e) { Log.w("SMPhone", "masar inject " + e.getClass().getSimpleName()); toast("تعذّر تشغيل المزامنة"); }
  }
  /** قيم GM_setValue: ملف لكل مفتاح (صفحات التأشيرات بتبقى كبيرة) */
  String store() throws Exception { StringBuilder o = new StringBuilder("{"); File[] f = gm(this).listFiles(); if (f != null) for (File x : f) { if (o.length() > 1) o.append(","); o.append(JSONObject.quote(new String(android.util.Base64.decode(x.getName(), 11), "UTF-8"))).append(":").append(read(new FileInputStream(x)).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")); } return o.append("}").toString(); }

  void onMsg(String s, JavaScriptReplyProxy rp, boolean mz) {
    try {
      JSONObject m = new JSONObject(s); String a = m.optString("a");
      if (a.equals("set")) { String k = m.getString("k"), v = m.getString("v"); if (k.length() > 60 || v.length() > 40_000_000 || !k.matches("smp?m?_?[A-Za-z0-9_.-]+")) return; new JSONTokener(v).nextValue(); File f = new File(gm(this), android.util.Base64.encodeToString(k.getBytes("UTF-8"), 11)); synchronized (LK) { if (v.equals("null") || v.equals("\"null\"")) f.delete(); else write(f, v); } }
      else if (a.equals("save")) { MainActivity.store(this, m.optString("name"), m.optString("mime"), m.getString("data"), false); }
      else if (a.equals("savefail")) toast("تعذّر حفظ الملف");
      else if (a.equals("cred")) { String[] c = mz && !wipe ? Cred.get(this, cur(this)) : null; rp.postMessage(new JSONObject().put("ev", "cred").put("u", c == null ? "" : c[0]).put("p", c == null ? "" : c[1]).toString()); }
      else if (a.equals("ent")) { String e = mz && !wipe ? p(this).getString("ent:" + cur(this), "") : ""; rp.postMessage(new JSONObject().put("ev", "ent").put("t", e).toString()); }
      else if (a.equals("entset")) { String e = m.optString("t").trim(); if (mz && !cur(this).isEmpty() && e.length() >= 3 && e.length() <= 200) { p(this).edit().putString("ent:" + cur(this), e).apply(); if (BuildConfig.DEBUG) Log.i("SMPhone", "entset"); } }
      else if (a.equals("entgo")) { if (BuildConfig.DEBUG) Log.i("SMPhone", "entgo"); }
      else if (a.equals("credset")) { if (mz && m.optString("u").length() <= 200 && m.optString("p").length() <= 200) { cu = m.optString("u"); cp = m.optString("p"); if (BuildConfig.DEBUG) Log.i("SMPhone", "credset"); } }
      else if (a.equals("req")) { String key = p(this).getString("key", ""), sb = p(this).getString("sb", ""), u = m.getString("u"), id = m.getString("id"); boolean get = m.optString("m").equals("GET");
        if (sb.isEmpty() || !u.startsWith(sb + "/") || !u.substring(sb.length()).matches(get ? "/functions/v1/mscript/[A-Za-z0-9._/-]+" : "/rest/v1/rpc/(masar|visa)_[a-z0-9_]+") || u.contains("..")) { rp.postMessage(new JSONObject().put("id", id).put("st", 403).put("t", "blocked").toString()); return; }
        EX.execute(() -> { JSONObject o = req(u, get, m, key); try { o.put("id", id); } catch (JSONException e) { /* */ } boolean live = o.optInt("st") == 200 && u.endsWith("/rpc/masar_station") && !m.optString("d").contains("\"release\":true"), bad = o.optInt("st") >= 400 && o.optString("t").contains("42501") && o.optString("t").contains("مفتاح"); runOnUiThread(() -> { if (live && !isDestroyed() && !wipe) { JSONObject g = null; try { g = new JSONObject(o.optString("t")).optJSONObject("agent"); } catch (JSONException e) { /* */ } if (g != null || ags(this).length() == 0) { live(g == null ? "" : g.optString("code"), g == null ? "" : g.optString("name")); if (ch != null) { try { JSONObject pl = new JSONObject(o.optString("t")).optJSONObject("plan"); cneed = "g" + (pl != null && pl.optBoolean("mut") ? ",mut" : "") + (pl != null && pl.optBoolean("wal") ? ",wal" : ""); } catch (JSONException e) { /* */ } if (g != null && !g.optString("code").equals(ch.optJSONObject(ci).optString("c"))) toast("الحساب المفتوح ليس " + ch.optJSONObject(ci).optString("n") + " — سيُزامَن الحساب المفتوح"); chSay(); } } }
          if (o.optInt("st") == 200 && u.endsWith("/rpc/masar_sync_st") && !isDestroyed()) chSt(m.optString("d")); if (bad) t.setText("انتهى إذن المزامنة — افتح «مسار» من البرنامج"); try { rp.postMessage(o.toString()); } catch (Exception e) { /* الصفحة اتغيّرت */ } }); }); }
    } catch (Exception e) { Log.w("SMPhone", "masar msg " + e.getClass().getSimpleName()); }
  }
  static JSONObject req(String u, boolean get, JSONObject m, String key) {
    JSONObject o = new JSONObject();
    try {
      HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection(); c.setInstanceFollowRedirects(false); c.setUseCaches(false); int to = Math.max(5000, Math.min(120000, m.optInt("to", 60000))); c.setConnectTimeout(20000); c.setReadTimeout(to);
      JSONObject h = m.optJSONObject("h"); if (h != null) for (Iterator<String> i = h.keys(); i.hasNext(); ) { String k = i.next(); if (k.matches("(?i)content-type|apikey|authorization")) c.setRequestProperty(k, h.getString(k)); }
      if (!get) { c.setRequestMethod("POST"); c.setDoOutput(true); try (OutputStream x = c.getOutputStream()) { x.write(m.optString("d").replace("\"st:PHONEKEY\"", "\"st:" + key + "\"").getBytes("UTF-8")); } }
      int st = c.getResponseCode(); InputStream i = st < 400 ? c.getInputStream() : c.getErrorStream(); o.put("st", st).put("t", i == null ? "" : read(i).replace(key.isEmpty() ? "\0" : key, "PHONEKEY"));
    } catch (Exception e) { try { o.put("st", 0).put("to", e instanceof SocketTimeoutException); } catch (JSONException x) { /* */ } }
    return o;
  }
  static String read(InputStream i) throws IOException { try (InputStream z = i) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; for (int x; (x = z.read(b)) > 0; ) { o.write(b, 0, x); if (o.size() > 60_000_000) throw new IOException("size"); } return o.toString("UTF-8"); } }
  static void write(File f, String s) throws IOException { File n = File.createTempFile("mzw", ".tmp", f.getParentFile().getName().equals("mz_gm") ? f.getParentFile().getParentFile() : f.getParentFile()); try (OutputStream o = new FileOutputStream(n)) { o.write(s.getBytes("UTF-8")); } if (!n.renameTo(f)) throw new IOException("ren"); }
  /** نسخة الاختبار بس: مسار وهمي من جهاز البناء */
  static WebResourceResponse fake(WebResourceRequest r) {
    Uri u = r.getUrl(); if (!mine(u)) return null;
    try { HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:8098/" + u.getHost() + u.getEncodedPath() + (u.getEncodedQuery() == null ? "" : "?" + u.getEncodedQuery())).openConnection(); return new WebResourceResponse(String.valueOf(c.getContentType()).split(";")[0], "utf-8", c.getInputStream()); } catch (Exception e) { return new WebResourceResponse("text/plain", "utf-8", 404, "nf", new HashMap<>(), new ByteArrayInputStream(new byte[0])); }
  }
}

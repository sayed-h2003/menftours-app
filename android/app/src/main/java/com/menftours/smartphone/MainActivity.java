package com.menftours.smartphone;

import android.app.Activity; import android.app.DownloadManager; import android.content.*; import android.net.Uri; import android.os.*; import android.provider.MediaStore; import android.util.Base64;
import android.webkit.*; import android.widget.Toast; import android.view.ViewGroup;
import androidx.webkit.*;
import org.json.*; import java.io.*; import java.util.*;

/** البرنامج نفسه جوه التطبيق + جسر «SMPhone» (لموقع البرنامج بس) بيشغّل مهام البنك على الموبايل. */
public class MainActivity extends Activity {
  WebView w; ValueCallback<Uri[]> pick; JavaScriptReplyProxy page; String nid = ""; Intent nx; final ArrayList<WebView> pops = new ArrayList<>(); boolean view;
  static String origin() { Uri u = Uri.parse(BuildConfig.HOME); return u.getScheme() + "://" + u.getAuthority(); }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    w = new WebView(this); setContentView(w, new ViewGroup.LayoutParams(-1, -1));
    WebSettings s = w.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setSupportMultipleWindows(true); s.setJavaScriptCanOpenWindowsAutomatically(true); s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true);   // (0.1.17) «حجم العرض» من البرنامج (viewport width)
    s.setSupportZoom(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false);   // تكبير وتصغير بإصبعين
    s.setUserAgentString(s.getUserAgentString() + " SmartManagerPhone/" + BuildConfig.VERSION_NAME);
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
      WebViewCompat.addWebMessageListener(w, "SMPhone", Collections.singleton(origin()), (v, m, src, main, rp) -> { if (origin().equals(src.getScheme() + "://" + src.getAuthority())) onMsg(m.getData(), rp); });
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) try { WebViewCompat.addDocumentStartJavaScript(w, asset("webshim.js"), Collections.singleton(origin())); } catch (Exception e) { android.util.Log.w("SMPhone", "shim " + e); }   // طباعة + مشاركة
    w.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return outside(r.getUrl(), r.isForMainFrame()); }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
    });
    w.setWebChromeClient(new Msg.Chrome(this, null) {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (pick != null) pick.onReceiveValue(null); pick = cb;
        try { startActivityForResult(chooser(p), 7); } catch (Exception e) { pick = null; return false; }
        return true;
      }
      // نافذة جديدة (طباعة/كشف) ⇒ شاشة فوق البرنامج، والروابط الخارجية ⇒ المتصفح
      @Override public boolean onCreateWindow(WebView v, boolean dlg, boolean gesture, Message msg) {
        // المحتوى بتاع البرنامج بس ⇒ النافذة اللي بتتفتح بعد تجهيز الملف (من غير لمسة لحظتها) مسموحة
        WebView n = new WebView(MainActivity.this); n.getSettings().setJavaScriptEnabled(true); n.getSettings().setDomStorageEnabled(true); n.getSettings().setBuiltInZoomControls(true); n.getSettings().setDisplayZoomControls(false);
        android.app.Dialog d = new android.app.Dialog(MainActivity.this, android.R.style.Theme_Material_Light_NoActionBar); d.setContentView(n, new ViewGroup.LayoutParams(-1, -1));
        n.setWebViewClient(new WebViewClient() { @Override public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r) { boolean o = outside(r.getUrl(), r.isForMainFrame()); if (o && x.getUrl() == null) d.dismiss(); return o; } });
        n.setWebChromeClient(new Msg.Chrome(MainActivity.this, null) { @Override public void onCloseWindow(WebView x) { d.dismiss(); } });
        n.setDownloadListener((u, ua, cd, mt, len) -> { view = u.startsWith("blob:") && (String.valueOf(mt).contains("pdf") || String.valueOf(mt).startsWith("image/")); download(u, ua, cd, mt, len); d.dismiss(); });   // ملف في نافذة ⇒ يتحفظ ويتفتح
        pops.add(n); d.setOnDismissListener(z -> { pops.remove(n); n.destroy(); w.requestFocus(); }); d.show();
        ((WebView.WebViewTransport) msg.obj).setWebView(n); msg.sendToTarget(); return true;
      }
      @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); }
    });
    w.setDownloadListener((u, ua, cd, mt, len) -> {
      if (!u.startsWith("blob:") || !String.valueOf(mt).contains("pdf")) { download(u, ua, cd, mt, len); return; }
      // مهلة ثانية ونص: ملف بيتطبع على طول ⇒ نافذة الطباعة بس، من غير القارئ
      new Handler(Looper.getMainLooper()).postDelayed(() -> { if (isDestroyed()) return; w.evaluateJavascript("window.__smpPdfAt?window.__smpPdfAt(" + JSONObject.quote(u) + "):'n'", r -> { if ("\"h\"".equals(r)) return; pdfView = "\"v\"".equals(r); download(u, ua, cd, mt, len); }); }, 1500);   // إطار طباعة مخفي ⇒ ولا حاجة · معاينة ظاهرة ⇒ قارئ PDF
    });
    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
    if (b == null || w.restoreState(b) == null) w.loadUrl(BuildConfig.HOME);
    try { Update.schedule(this); } catch (Exception e) { android.util.Log.w("SMPhone", "sched " + e); }
    try { Agent.plan(this); } catch (Exception e) { android.util.Log.w("SMPhone", "agent " + e); } if (b == null) { opened(getIntent()); if (Recv.is(getIntent())) Recv.take(this, getIntent()); }   // الفحص في الخلفية ما يوقفش البرنامج
  }
  /** بعد الطباعة أو المشاركة أو نافذة: التركيز بيرجع للبرنامج (من غيره النسخ للحافظة بيترفض) */
  @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f && w != null && !w.hasFocus()) w.requestFocus(); }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); if (i.getBooleanExtra("upd", false)) Update.asked = 0; opened(i); if (Recv.is(i)) Recv.take(this, i); if (i.getBooleanExtra("stmt", false)) pushStmt(); }
  /** المشاركة للصفحة: لو لسه بتحمّل ⇒ مع hello. بتتمسح لما الصفحة تأكد أو بعد نص ساعة */
  void pushShare() { if (Recv.last == null || page == null) return; if (SystemClock.elapsedRealtime() - Recv.at > 1800_000L) { Recv.last = null; return; } Update.touched = true; try { page.postMessage(Recv.last.toString()); } catch (Exception e) { page = null; } }
  /** معاملات الكشف للصفحة: من الذاكرة بس، وبتتمسح لما الصفحة تأكد أو بعد ربع ساعة */
  void pushStmt() { if (Read.out == null || page == null) return; if (SystemClock.elapsedRealtime() - Read.outAt > 900_000L) { Read.out = null; return; } Update.touched = true; try { page.postMessage(Read.out.toString()); } catch (Exception e) { page = null; } }
  /** ضغطة على تنبيه ⇒ البرنامج بيفتح تفاصيله (لو لسه بيحمّل بتستنى hello) */
  void opened(Intent i) { String n = i == null ? null : i.getStringExtra("nid"); if (n == null || !n.matches("[A-Za-z0-9_.:-]{1,80}")) return; nid = n; nx = i; Update.touched = true; if (page != null) try { page.postMessage(open(new JSONObject().put("ev", "open").put("id", nid)).toString()); nid = ""; } catch (Exception e) { page = null; } }
  /** النوع والنص والمرجع مع الضغطة: البرنامج بيفتح الشاشة والفلتر المناسب من غير ما يستنى الجرس */
  JSONObject open(JSONObject o) throws JSONException { if (nx != null) for (String x : new String[]{"nk", "nt", "nr"}) { String v = nx.getStringExtra(x); if (v != null && !v.isEmpty()) o.put(x, v.length() > 400 ? v.substring(0, 400) : v); } return o; }
  void agent(JavaScriptReplyProxy rp) throws JSONException { rp.postMessage(new JSONObject().put("ev", "agent").put("st", Agent.state(this)).toString()); }
  @Override protected void onResume() { super.onResume(); Update.check(this); }
  /** لمسة أو زرار حقيقي بس = المستخدم بيشتغل (onUserInteraction بيتنادى كمان مع طلب الأذونات عند الفتح) */
  @Override public boolean dispatchTouchEvent(android.view.MotionEvent e) { Update.touched = true; return super.dispatchTouchEvent(e); }
  @Override public boolean dispatchKeyEvent(android.view.KeyEvent e) { if (e.getKeyCode() != android.view.KeyEvent.KEYCODE_BACK) Update.touched = true; return super.dispatchKeyEvent(e); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); w.saveState(b); }
  @Override protected void onDestroy() { for (WebView x : new ArrayList<>(pops)) x.destroy(); pops.clear(); w.destroy(); super.onDestroy(); }
  /** الرجوع: البرنامج بيقفل النافذة المفتوحة أو يرجع للشاشة اللي قبلها ({ev:'back'} ⇄ {a:'back', ok}). مفيش حاجة يرجع لها ⇒ التطبيق يروح للخلفية */
  int bk, bkOk; boolean bkSup;
  @Override public void onBackPressed() {
    if (page == null) { backOld(); return; } int id = ++bk; try { page.postMessage("{\"ev\":\"back\",\"id\":" + id + "}"); } catch (Exception e) { page = null; backOld(); return; }
    new Handler(Looper.getMainLooper()).postDelayed(() -> { if (bkOk < id && bk == id && !isDestroyed()) backOld(); }, bkSup ? 2500 : 700);
  }
  void backOld() { if (!bkSup && w.canGoBack()) w.goBack(); else moveTaskToBack(true); }
  /** اختيار ملف: كل الأنواع اللي الشاشة بتقبلها (أندرويد كان بياخد أول نوع بس) + «الكاميرا» لو الصور مقبولة */
  File cam;
  Intent chooser(WebChromeClient.FileChooserParams p) {
    LinkedHashSet<String> t = new LinkedHashSet<>(); boolean any = false;
    for (String a : p.getAcceptTypes()) for (String x : a.split(",")) { x = x.trim().toLowerCase(Locale.ROOT); if (x.isEmpty()) continue; if (x.startsWith(".")) { String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(x.substring(1)); if (m == null) any = true; else t.add(m); } else t.add(x); }
    if (t.contains("text/csv")) t.addAll(Arrays.asList("text/comma-separated-values", "application/csv", "text/plain")); if (t.contains("application/zip")) t.add("application/x-zip-compressed"); if (any || t.contains("*/*")) t.clear();
    Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(t.size() == 1 ? t.iterator().next() : "*/*"); if (t.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, t.toArray(new String[0]));
    if (p.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    boolean img = false; for (String x : t) if (x.startsWith("image/")) img = true; cam = null; Intent c = Intent.createChooser(i, p.getTitle());
    if (img) try {
      File d = new File(getCacheDir(), "cam"); d.mkdirs(); File[] l = d.listFiles(); if (l != null) for (File f : l) if (System.currentTimeMillis() - f.lastModified() > 3600_000L) f.delete();
      cam = new File(d, "صورة " + new java.text.SimpleDateFormat("yyyy-MM-dd HH-mm-ss", Locale.ROOT).format(new Date()) + ".jpg"); Uri u = camUri(); Intent k = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION); k.setClipData(ClipData.newRawUri("", u));
      c.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{k});
    } catch (Exception e) { cam = null; }
    return c;
  }
  Uri camUri() { return new Uri.Builder().scheme("content").authority(Out.AUTH).appendPath("cam").appendPath(cam.getName()).build(); }

  boolean outside(Uri u, boolean main) {
    String s = u.getScheme(); if (!main || u.toString().startsWith(origin() + "/") || "about".equals(s) || "blob".equals(s) || "data".equals(s)) return false;
    if (Masar.mine(u) && Masar.has(this)) { Masar.open(this, u.toString()); return true; }   // طباعة التأشيرات من البرنامج ⇒ شاشة مسار جوه التطبيق
    try { if ("https".equals(s) || "http".equals(s) || "tel".equals(s) || "mailto".equals(s) || "whatsapp".equals(s)) startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { toast("مفيش تطبيق يفتح الرابط ده"); }
    return true;
  }
  void download(String url, String ua, String cd, String mime, long len) {
    if (url.startsWith("blob:") || url.startsWith("data:")) {   // الملف جوه الصفحة ⇒ الصفحة بتبعته على الجسر
      w.evaluateJavascript("(async()=>{try{const u=" + JSONObject.quote(url) + ",r=await fetch(u),b=await r.blob(),f=new FileReader();f.onload=()=>SMPhone.postMessage(JSON.stringify({a:'" + (pdfView ? "view" : "save") + "',name:'',mime:b.type,data:String(f.result).split(',')[1]}));f.readAsDataURL(b)}catch(e){SMPhone.postMessage(JSON.stringify({a:'savefail'}))}})()", null); pdfView = false; return;
    }
    if (!url.startsWith("https:")) return;
    try { DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url)); r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED); r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, URLUtil.guessFileName(url, cd, mime)); ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r); toast("بينزّل…"); }
    catch (Exception e) { outside(Uri.parse(url), true); }
  }
  void save(String name, String mime, String b64) { store(this, name, mime, b64, view); view = false; }
  static void store(Activity a, String name, String mime, String b64, boolean view) {
    try {
      if (Build.VERSION.SDK_INT < 29) { toast(a, "التنزيل محتاج أندرويد 10 أو أحدث"); return; }
      String m = mime == null || mime.isEmpty() ? "application/octet-stream" : mime.split(";")[0], n = name.replaceAll("[\\\\/:*?\"<>|]", "_"); if (n.isEmpty()) { String x = MimeTypeMap.getSingleton().getExtensionFromMimeType(m); n = "SmartManager_" + System.currentTimeMillis() + (x == null ? "" : "." + x); }
      ContentValues c = new ContentValues(); c.put(MediaStore.Downloads.DISPLAY_NAME, n); c.put(MediaStore.Downloads.MIME_TYPE, m);
      Uri u = a.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c);
      try (OutputStream o = a.getContentResolver().openOutputStream(u)) { o.write(Base64.decode(b64, Base64.DEFAULT)); }
      toast(a, "تم الحفظ في التنزيلات: " + n); if (view) try { a.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, m).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); } catch (ActivityNotFoundException e) { /* مفيش برنامج يفتحه */ }
    } catch (Exception e) { toast(a, "تعذّر حفظ الملف"); }
  }
  static void toast(Activity a, String t) { Toast.makeText(a, t, Toast.LENGTH_LONG).show(); }
  void toast(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }
  @Override protected void onActivityResult(int q, int r, Intent d) {
    if (q != 7 || pick == null) return; Uri[] o = null;
    if (r == RESULT_OK && d != null) { if (d.getClipData() != null) { o = new Uri[d.getClipData().getItemCount()]; for (int i = 0; i < o.length; i++) o[i] = d.getClipData().getItemAt(i).getUri(); } else if (d.getData() != null) o = new Uri[]{d.getData()}; }
    if (o == null && r == RESULT_OK && cam != null && cam.length() > 0) o = new Uri[]{camUri()}; cam = null;   // صورة من الكاميرا (بتفضل جوه التطبيق وتتمسح بعد ساعة)
    pick.onReceiveValue(o); pick = null;
  }

  boolean pdfView;
  // ── الجسر ── {a:'hello'} ⇒ {ev:'hello', w, ver, busy} · {a:'run', job:{id,kind,ref,args,key,vars,url}} · {a:'stop'} · {a:'save'}
  void onMsg(String t, JavaScriptReplyProxy rp) {
    try {
      JSONObject m = new JSONObject(t); String a = m.optString("a");
      if (a.equals("hello")) { page = rp; rp.postMessage(open(new JSONObject().put("ev", "hello").put("w", Job.worker(this)).put("ver", BuildConfig.VERSION_NAME).put("model", Build.MODEL).put("agent", Agent.state(this)).put("masar", Masar.has(this)).put("open", nid)).toString()); if (BuildConfig.DEBUG && !nid.isEmpty()) android.util.Log.i("SMPhone", "open via hello " + nid); nid = ""; pushShare(); pushStmt(); }
      else if (a.equals("sharegot")) { if (Recv.last != null && Recv.last.optString("id").equals(m.optString("id"))) { Recv.last = null; android.util.Log.i("SMPhone", "share ok"); } }
      else if (a.equals("stmtgot")) { if (Read.out != null && Read.out.optString("id").equals(m.optString("id"))) { Read.out = null; android.util.Log.i("SMPhone", "stmt ok"); } }
      else if (a.equals("back")) { bkSup = true; int id = m.optInt("id"); if (id == bk && bkOk < id) { bkOk = id; if (!m.optBoolean("ok")) moveTaskToBack(true); if (BuildConfig.DEBUG) android.util.Log.i("SMPhone", "back " + m.optBoolean("ok")); } }
      else if (a.equals("run")) { page = rp; JSONObject j = m.getJSONObject("job"); String bad = Job.check(j); if (bad != null) { if (!bad.equals("url")) Job.fail(j, bad); rp.postMessage(new JSONObject().put("ev", "refused").put("why", bad).toString()); return; } Job.start(this, j, recv); }
      else if (a.equals("stop")) startService(new Intent(this, BankService.class).setAction("stop"));
      else if (a.equals("save")) save(m.optString("name"), m.optString("mime"), m.getString("data"));
      else if (a.equals("agent")) { page = rp; if (m.has("on")) Agent.set(this, m); agent(rp); }   // إعدادات الإشعارات/الاحتياطي (المفتاح بيتكتب هنا وما بيرجعش للصفحة أبداً)
      else if (a.equals("masar")) {   // {core, sb, key?, go:رابط} تجهيز وفتح · {off:true} مسح
        if (m.optBoolean("off")) { Masar.clear(this); rp.postMessage("{\"ev\":\"masar\",\"ok\":true,\"has\":false}"); return; }
        boolean ok = Masar.set(this, m); if (ok) { if (m.optBoolean("pick")) Masar.open(this, m.optString("go"), m.optString("ag")); else Masar.open(this, m.optString("go")); } rp.postMessage(new JSONObject().put("ev", "masar").put("ok", ok).put("has", Masar.has(this)).toString());
      }
      else if (a.equals("notify")) Agent.show(this, m.optString("id"), m.optString("k"), m.optString("t"));
      else if (a.equals("seen")) Agent.seen(this, m.optJSONArray("ids"));
      else if (a.equals("batt")) { if (!Agent.free(this)) startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
      else if (a.equals("ntfset")) startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
      else if (a.equals("share")) { String id = m.optString("id"); boolean ok = true; try { Out.share(this, m); } catch (Exception e) { ok = false; toast("تعذّرت المشاركة"); } rp.postMessage(new JSONObject().put("ev", "shim").put("id", id).put("ok", ok).toString()); }
      else if (a.equals("print")) print(m, rp);
      else if (a.equals("copy")) { String cp = m.optString("t"), h = m.optString("h"); boolean ok = !cp.isEmpty() && cp.length() + h.length() <= 400000; if (ok) try { getSystemService(ClipboardManager.class).setPrimaryClip(h.isEmpty() ? ClipData.newPlainText("", cp) : ClipData.newHtmlText("", cp, h)); } catch (RuntimeException e) { ok = false; } rp.postMessage(shimDone(m.optString("id"), ok)); }
      else if (a.equals("copyimg")) { boolean ok = true; try { Out.clip(this, m.optString("mime"), m.getString("data")); } catch (Exception e) { ok = false; android.util.Log.w("SMPhone", "copyimg " + e.getClass().getSimpleName()); } rp.postMessage(shimDone(m.optString("id"), ok)); }
      else if (a.equals("view")) try { Out.view(this, m.optString("name"), m.optString("mime"), m.getString("data")); } catch (ActivityNotFoundException e) { store(this, m.optString("name"), m.optString("mime"), m.getString("data"), false); toast("مفيش تطبيق يفتح ملفات PDF — الملف اتحفظ في التنزيلات"); }
      else if (a.equals("savefail")) toast("تعذّر حفظ الملف");
    } catch (Exception e) { try { rp.postMessage("{\"ev\":\"refused\",\"why\":\"bad\"}"); } catch (Exception x) { /* */ } }
  }
  static String shimDone(String id) { return shimDone(id, true); }
  static String shimDone(String id, boolean ok) { return "{\"ev\":\"shim\",\"ok\":" + ok + ",\"id\":" + JSONObject.quote(id) + "}"; }
  void print(JSONObject m, JavaScriptReplyProxy rp) {
    String k = m.optString("kind"), t = m.optString("title"); boolean l = m.optBoolean("land"); Runnable end = () -> runOnUiThread(() -> { try { rp.postMessage(shimDone(m.optString("id"))); } catch (Exception e) { /* الصفحة اتقفلت */ } });
    try {
      if (k.equals("html")) Out.html(this, m.getString("html"), m.optString("base"), t, l, end); else if (k.equals("pdf")) Out.pdf(this, Base64.decode(m.getString("data"), Base64.DEFAULT), t, end);
      else if (k.equals("top")) Out.print(this, w, t, l, end); else if (k.equals("pop") && !pops.isEmpty()) Out.print(this, pops.get(pops.size() - 1), t, l, end); else throw new Exception("kind");
    } catch (Exception e) { android.util.Log.w("SMPhone", "print " + e); toast("تعذّرت الطباعة"); end.run(); }
  }
  String asset(String n) throws IOException { try (InputStream i = getAssets().open(n)) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; for (int x; (x = i.read(b)) > 0; ) o.write(b, 0, x); return o.toString("UTF-8"); } }
  final ResultReceiver recv = new ResultReceiver(new Handler(Looper.getMainLooper())) {
    @Override protected void onReceiveResult(int c, Bundle b) { String s = b == null ? null : b.getString("m"); if (s != null && page != null) try { page.postMessage(s); } catch (Exception e) { /* الصفحة اتقفلت */ } }
  };
}

package com.menftours.smartphone;

import android.app.Activity; import android.content.*; import android.database.*; import android.net.Uri; import android.os.*; import android.print.*; import android.provider.OpenableColumns; import android.util.Base64; import android.webkit.*;
import org.json.*; import java.io.*; import java.util.*;

/** الطباعة والمشاركة (webshim.js ⇒ هنا). ملفات المشاركة في cache وبتتقري بإذن مؤقت للتطبيق اللي المستخدم اختاره بس. */
public class Out extends ContentProvider {
  static final String AUTH = "com.menftours.smartphone.out";
  static File dir(Context c) { return new File(c.getCacheDir(), "share"); }
  static String safe(String n, String def) { String s = String.valueOf(n).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim(); while (s.startsWith(".")) s = s.substring(1); return s.isEmpty() ? def : s.length() > 120 ? s.substring(s.length() - 120) : s; }

  // ── المشاركة ──
  static void share(Activity a, JSONObject m) throws Exception {
    JSONArray f = m.optJSONArray("files"); ArrayList<Uri> u = new ArrayList<>(); String mime = null; File d = dir(a); BankService.wipe(d);
    for (int i = 0; f != null && i < f.length() && i < 30; i++) {
      JSONObject x = f.getJSONObject(i); String n = safe(x.optString("name"), "file" + i), t = x.optString("mime", "application/octet-stream").split(";")[0]; File p = new File(d, String.valueOf(i)); p.mkdirs();
      try (OutputStream o = new FileOutputStream(new File(p, n))) { o.write(Base64.decode(x.getString("data"), Base64.DEFAULT)); }
      u.add(new Uri.Builder().scheme("content").authority(AUTH).appendPath(String.valueOf(i)).appendPath(n).build()); mime = mime == null || mime.equals(t) ? t : mime.split("/")[0].equals(t.split("/")[0]) ? t.split("/")[0] + "/*" : "*/*";
    }
    Intent s = new Intent(u.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND).setType(mime == null ? "text/plain" : mime); String t = m.optString("text"), ti = m.optString("title");
    if (!t.isEmpty()) s.putExtra(Intent.EXTRA_TEXT, t); if (!ti.isEmpty()) s.putExtra(Intent.EXTRA_SUBJECT, ti);
    if (u.size() == 1) s.putExtra(Intent.EXTRA_STREAM, u.get(0)); else if (u.size() > 1) s.putParcelableArrayListExtra(Intent.EXTRA_STREAM, u);
    if (!u.isEmpty()) { ClipData c = ClipData.newRawUri("", u.get(0)); for (int i = 1; i < u.size(); i++) c.addItem(new ClipData.Item(u.get(i))); s.setClipData(c); s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); }
    a.startActivity(Intent.createChooser(s, ti.isEmpty() ? "مشاركة" : ti));
  }
  /** ملف مؤقت في cache/clip أو cache/view: بيفضل آخر نسختين بس */
  static Uri temp(Context c, String k, String n, String b64) throws Exception {
    File d = new File(c.getCacheDir(), k); d.mkdirs(); File[] l = d.listFiles(); if (l != null) { Arrays.sort(l, (a, b) -> Long.compare(b.lastModified(), a.lastModified())); for (int i = 1; i < l.length; i++) l[i].delete(); }
    byte[] b = Base64.decode(b64, Base64.DEFAULT); if (b.length == 0) throw new IOException("empty"); try (OutputStream o = new FileOutputStream(new File(d, n))) { o.write(b); } return new Uri.Builder().scheme("content").authority(AUTH).appendPath(k).appendPath(n).build();
  }
  /** صورة للحافظة: التطبيق اللي بيلصق بياخد إذن قراءة مؤقت من أندرويد */
  static void clip(Context c, String mime, String b64) throws Exception {
    if (!mime.startsWith("image/")) throw new IOException("mime"); String x = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime.split(";")[0]);
    c.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newUri(c.getContentResolver(), "Smart Manager", temp(c, "clip", "image_" + System.currentTimeMillis() + "." + (x == null ? "png" : x), b64)));
  }
  static void view(Activity a, String name, String mime, String b64) throws Exception {
    Uri u = temp(a, "view", safe(name, "ملف_" + System.currentTimeMillis() + ".pdf"), b64); a.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
  }
  @Override public boolean onCreate() { return true; }
  File file(Uri u) throws FileNotFoundException {
    List<String> s = u.getPathSegments(); if (s.size() == 2 && s.get(0).equals("apk") && s.get(1).equals("SmartManager.apk") && Update.file(getContext()).isFile()) return Update.file(getContext());   // ملف التحديث لمثبّت أندرويد
    if (s.size() != 2 || !s.get(0).matches("\\d{1,2}|clip|view|cam") || !s.get(1).equals(safe(s.get(1), ""))) throw new FileNotFoundException(); File f = new File(s.get(0).matches("\\d+") ? new File(dir(getContext()), s.get(0)) : new File(getContext().getCacheDir(), s.get(0)), s.get(1)); if (!f.isFile()) throw new FileNotFoundException(); return f;
  }
  @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException { if (mode.startsWith("w")) { List<String> s = u.getPathSegments(); if (s.size() != 2 || !s.get(0).equals("cam") || !s.get(1).equals(safe(s.get(1), "")) || !s.get(1).endsWith(".jpg")) throw new FileNotFoundException(); File d = new File(getContext().getCacheDir(), "cam"); d.mkdirs(); return ParcelFileDescriptor.open(new File(d, s.get(1)), ParcelFileDescriptor.parseMode(mode)); }   // تطبيق الكاميرا بيكتب الصورة بإذن مؤقت
    if (!"r".equals(mode)) throw new FileNotFoundException(); return ParcelFileDescriptor.open(file(u), ParcelFileDescriptor.MODE_READ_ONLY); }
  @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
    try { File f = file(u); String[] c = p == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : p; MatrixCursor m = new MatrixCursor(c); Object[] r = new Object[c.length]; for (int i = 0; i < c.length; i++) r[i] = OpenableColumns.DISPLAY_NAME.equals(c[i]) ? f.getName() : OpenableColumns.SIZE.equals(c[i]) ? (Object) f.length() : null; m.addRow(r); return m; } catch (FileNotFoundException e) { return null; }
  }
  @Override public String getType(Uri u) { String n = String.valueOf(u.getLastPathSegment()), t = MimeTypeMap.getSingleton().getMimeTypeFromExtension(n.substring(n.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)); return t == null ? "application/octet-stream" : t; }
  @Override public Uri insert(Uri u, ContentValues v) { return null; } @Override public int delete(Uri u, String s, String[] a) { return 0; } @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }

  // ── الطباعة ──
  static WebView temp;   // مرجع ثابت لحد ما الطباعة تخلص
  static void print(Activity a, WebView v, String title, boolean land, Runnable end) {
    PrintDocumentAdapter in = v.createPrintDocumentAdapter(safe(title, "Smart Manager"));
    job(a, title, land, new PrintDocumentAdapter() {
      @Override public void onStart() { in.onStart(); } @Override public void onLayout(PrintAttributes o, PrintAttributes n, CancellationSignal c, LayoutResultCallback r, Bundle b) { in.onLayout(o, n, c, r, b); }
      @Override public void onWrite(PageRange[] p, ParcelFileDescriptor d, CancellationSignal c, WriteResultCallback r) { in.onWrite(p, d, c, r); } @Override public void onFinish() { in.onFinish(); end.run(); }
    });
  }
  static void html(Activity a, String html, String base, String title, boolean land, Runnable end) {
    WebView v = new WebView(a); temp = v; v.getSettings().setJavaScriptEnabled(false); boolean[] once = {false};
    v.setWebViewClient(new WebViewClient() { @Override public void onPageFinished(WebView x, String u) { if (once[0]) return; once[0] = true; Handler h = new Handler(Looper.getMainLooper()); /* مش x.postDelayed: صفحة مش معلّقة على الشاشة عمرها ما بتنفّذه */ h.postDelayed(() -> { if (!a.isFinishing()) print(a, x, title, land, () -> { end.run(); temp = null; h.postDelayed(x::destroy, 1000); }); }, 700); } @Override public boolean shouldOverrideUrlLoading(WebView x, WebResourceRequest r) { return true; } });
    v.loadDataWithBaseURL(base.startsWith("https://") ? base : MainActivity.origin(), html, "text/html", "UTF-8", null);
  }
  static void pdf(Activity a, byte[] b, String title, Runnable end) {
    job(a, title, false, new PrintDocumentAdapter() {
      @Override public void onLayout(PrintAttributes o, PrintAttributes n, CancellationSignal c, LayoutResultCallback r, Bundle x) { if (c.isCanceled()) r.onLayoutCancelled(); else r.onLayoutFinished(new PrintDocumentInfo.Builder(safe(title, "file") + ".pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(), !n.equals(o)); }
      @Override public void onWrite(PageRange[] p, ParcelFileDescriptor d, CancellationSignal c, WriteResultCallback r) { try (OutputStream o = new FileOutputStream(d.getFileDescriptor())) { o.write(b); r.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES}); } catch (IOException e) { r.onWriteFailed("pdf"); } }
      @Override public void onFinish() { end.run(); }
    });
  }
  static void job(Activity a, String title, boolean land, PrintDocumentAdapter d) {
    PrintAttributes.MediaSize s = PrintAttributes.MediaSize.ISO_A4; a.getSystemService(PrintManager.class).print(safe(title, "Smart Manager"), d, new PrintAttributes.Builder().setMediaSize(land ? s.asLandscape() : s).build());
  }
}

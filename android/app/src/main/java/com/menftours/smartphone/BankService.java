package com.menftours.smartphone;

import android.app.*; import android.content.*; import android.content.res.AssetManager; import android.graphics.PixelFormat; import android.hardware.display.*; import android.media.ImageReader; import android.net.*; import android.os.*; import android.system.Os; import android.util.Log; import android.webkit.*;
import org.json.*; import java.io.*; import java.util.*; import java.util.zip.*;

/** عملية «:bank» المعزولة: متصفح على شاشة وهمية (بيشتغل والموبايل مقفول) + Node بيشغّل نفس سكربتات جهاز المكتب. */
public class BankService extends Service {
  static final String TAG = "SMPhone", CH = "bank"; static final int ND = 1, NR = 2;
  static { System.loadLibrary("node"); System.loadLibrary("smp"); }
  static native int startNode(String[] args, String[] vars);

  final Handler ui = new Handler(Looper.getMainLooper()); WebView web; VirtualDisplay vd; ImageReader ir; Presentation pres; PowerManager.WakeLock wl;
  OutputStream ctl; final Object lk = new Object(); JSONObject cur; ResultReceiver recv; File dir; boolean booted;

  @Override public IBinder onBind(Intent i) { return new Binder(); }   // للمراقبة بس (Job.watch)
  @Override public void onCreate() {
    super.onCreate(); WebView.setDataDirectorySuffix("bank"); WebView.setWebContentsDebuggingEnabled(true);   // المقبس متاح لنفس التطبيق بس
    NotificationManager m = getSystemService(NotificationManager.class); m.createNotificationChannel(new NotificationChannel(CH, "مزامنة البنك", NotificationManager.IMPORTANCE_LOW)); m.createNotificationChannel(new NotificationChannel(CH + "2", "نتيجة مهام البنك", NotificationManager.IMPORTANCE_DEFAULT));
  }
  Notification note(String t, boolean run) {
    PendingIntent p = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
    return new Notification.Builder(this, run ? CH : CH + "2").setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("Smart Manager").setContentText(t).setContentIntent(p).setOngoing(run).setAutoCancel(!run).build();
  }
  void tell(JSONObject o) { if (recv != null) { Bundle b = new Bundle(); b.putString("m", o.toString()); recv.send(1, b); } }
  @Override public int onStartCommand(Intent i, int f, int id) {
    String a = i == null ? "" : String.valueOf(i.getAction());
    if (a.equals("stop")) { if (cur == null) stopSelf(); else send("{\"c\":\"stop\"}"); return START_NOT_STICKY; }
    startForeground(ND, note("مهمة البنك شغالة على الموبايل…", true));
    if (!a.equals("run")) { if (cur == null) quit(); return START_NOT_STICKY; }
    try {
      JSONObject j = new JSONObject(i.getStringExtra("job")); ResultReceiver r = i.getParcelableExtra("r");
      if (cur != null) { Job.fail(j, "busy"); if (r != null) { Bundle b = new Bundle(); b.putString("m", "{\"ev\":\"refused\",\"why\":\"busy\"}"); r.send(1, b); } return START_NOT_STICKY; }
      cur = j; recv = r; wl = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "smp:bank"); wl.acquire(30 * 60000L);
      browser(); if (!booted) { booted = true; new Thread(this::boot).start(); } else go();
    } catch (Exception e) { Log.e(TAG, "start " + e); done(false, "start"); }
    return START_NOT_STICKY;
  }
  void browser() {
    if (web != null) return;
    ir = ImageReader.newInstance(1366, 900, PixelFormat.RGBA_8888, 2); ir.setOnImageAvailableListener(r -> { try (android.media.Image x = r.acquireLatestImage()) { /* بنفضّي الصور علشان الرسم يكمّل */ } catch (Exception e) { /* */ } }, ui);
    vd = getSystemService(DisplayManager.class).createVirtualDisplay("bank", 1366, 900, 160, ir.getSurface(), DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY | DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION);
    pres = new Presentation(this, vd.getDisplay()); web = new WebView(pres.getContext());
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setUseWideViewPort(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setSaveFormData(false);
    web.setWebViewClient(new WebViewClient() { @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return false; } @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { done(false, "renderer"); return true; } });
    pres.setContentView(web, new android.view.ViewGroup.LayoutParams(-1, -1)); pres.show(); web.loadUrl("about:blank");
  }
  // ── أول مرة: فك السكربتات + مقبسين جوه فولدر التطبيق + تشغيل Node ──
  void boot() {
    try {
      dir = getFilesDir(); File node = new File(dir, "node"), mark = new File(dir, "node.ver"); String ver = BuildConfig.VERSION_NAME + ":" + getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
      if (!mark.exists() || !read(mark).equals(ver)) { wipe(node); unzip(getAssets(), node); try (FileWriter w = new FileWriter(mark)) { w.write(ver); } }
      File cs = new File(dir, "c.sock"), ds = new File(dir, "d.sock");
      serve(ds, s -> pipeDev(s)); serve(cs, s -> { synchronized (lk) { ctl = s.getOutputStream(); } go(); BufferedReader r = new BufferedReader(new InputStreamReader(s.getInputStream(), "UTF-8")); for (String l; (l = r.readLine()) != null; ) line(l); });
      int rc = startNode(new String[]{"node", new File(node, "host.cjs").getPath()}, new String[]{"HOME", dir.getPath(), "TMPDIR", getCacheDir().getPath(), "SMP_CTL", cs.getPath(), "SMP_DEV", ds.getPath(), "PLAYWRIGHT_BROWSERS_PATH", getCacheDir().getPath(), "SMP_DEBUG", BuildConfig.DEBUG ? "1" : "0"});
      Log.e(TAG, "node exit " + rc); ui.post(() -> done(false, "node-exit"));
    } catch (Throwable e) { Log.e(TAG, "boot " + e); ui.post(() -> done(false, "boot")); }
  }
  interface H { void on(LocalSocket s) throws Exception; }
  void serve(File p, H h) throws Exception {
    p.delete(); LocalSocket b = new LocalSocket(); b.bind(new LocalSocketAddress(p.getPath(), LocalSocketAddress.Namespace.FILESYSTEM)); Os.chmod(p.getPath(), 0600);
    LocalServerSocket ss = new LocalServerSocket(b.getFileDescriptor());
    new Thread(() -> { while (true) try { LocalSocket s = ss.accept(); new Thread(() -> { try { h.on(s); } catch (Exception e) { Log.w(TAG, "sock " + e); } }).start(); } catch (IOException e) { b.isBound(); return; } }).start();
  }
  void pipeDev(LocalSocket s) throws Exception {
    LocalSocket d = new LocalSocket(); d.connect(new LocalSocketAddress("webview_devtools_remote_" + android.os.Process.myPid()));
    Thread t = new Thread(() -> copy(s, d)); t.start(); copy(d, s); t.join();
  }
  static void copy(LocalSocket a, LocalSocket b) { byte[] x = new byte[65536]; try { InputStream i = a.getInputStream(); OutputStream o = b.getOutputStream(); for (int n; (n = i.read(x)) > 0; ) { o.write(x, 0, n); o.flush(); } } catch (IOException e) { /* */ } finally { try { b.shutdownOutput(); } catch (IOException e) { /* */ } } }
  void send(String s) { new Thread(() -> { synchronized (lk) { try { if (ctl != null) { ctl.write((s + "\n").getBytes("UTF-8")); ctl.flush(); } } catch (IOException e) { Log.w(TAG, "ctl " + e); } } }).start(); }
  void go() { JSONObject j = cur; if (j != null) try { j.put("tz", TimeZone.getTimeZone("Africa/Cairo").getOffset(System.currentTimeMillis()) / 60000); send(new JSONObject().put("c", "run").put("job", j).toString()); } catch (JSONException e) { /* */ } }
  void line(String l) {
    if (BuildConfig.DEBUG) Log.i("SMPHOST", l);
    ui.post(() -> { try { JSONObject o = new JSONObject(l); if ("done".equals(o.optString("ev"))) { tell(o); done(o.optBoolean("ok"), null); } else if (!"log".equals(o.optString("ev"))) tell(o); } catch (Exception e) { /* */ } });
  }
  void done(boolean ok, String why) {
    if (cur == null) return; boolean tf = "transfer".equals(cur.optString("kind"));
    if (why != null) Job.fail(cur, why); if (why != null) try { tell(new JSONObject().put("ev", "done").put("ok", false).put("err", why)); } catch (JSONException e) { /* */ }
    why0 = why != null; cur = null; getSystemService(NotificationManager.class).notify(NR, note(ok ? (tf ? "مهمة التحويل خلصت — راجع نتيجتها في البرنامج" : "مزامنة البنك خلصت ✓") : (tf ? "مهمة التحويل وقفت — راجع حالتها في البرنامج قبل أي إعادة" : "مزامنة البنك ما كملتش — السبب في شاشة البنوك"), false)); quit();
  }
  boolean why0;   // فشل برّه Node ⇒ نستنى قفل المهمة في السحابة قبل قفل العملية
  void quit() {
    if (wl != null && wl.isHeld()) wl.release();
    CookieManager.getInstance().removeAllCookies(null); WebStorage.getInstance().deleteAllData(); if (web != null) { web.clearCache(true); web.clearHistory(); }
    stopForeground(STOP_FOREGROUND_REMOVE); ui.postDelayed(() -> { if (cur == null) { stopSelf(); if (pres != null) pres.dismiss(); if (web != null) web.destroy(); if (vd != null) vd.release(); android.os.Process.killProcess(android.os.Process.myPid()); } }, why0 ? 9000 : 1500);   // العملية بتتقفل بعد كل مهمة: مفيش جلسة بنك بتفضل في الذاكرة
  }
  static String read(File f) throws IOException { try (BufferedReader r = new BufferedReader(new FileReader(f))) { return String.valueOf(r.readLine()); } }
  static void wipe(File f) { File[] l = f.listFiles(); if (l != null) for (File x : l) wipe(x); f.delete(); }
  static void unzip(AssetManager am, File to) throws IOException {
    String root = to.getCanonicalPath() + "/"; byte[] b = new byte[65536];
    try (ZipInputStream z = new ZipInputStream(new BufferedInputStream(am.open("node.zip")))) { for (ZipEntry e; (e = z.getNextEntry()) != null; ) { File f = new File(to, e.getName()); if (!f.getCanonicalPath().startsWith(root)) throw new IOException("zip"); if (e.isDirectory()) { f.mkdirs(); continue; } f.getParentFile().mkdirs(); try (OutputStream o = new BufferedOutputStream(new FileOutputStream(f))) { for (int n; (n = z.read(b)) > 0; ) o.write(b, 0, n); } } }
  }
}

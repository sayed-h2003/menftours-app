package com.menftours.smartphone;

/** بيجهّز Firebase قبل ما أي إشارة توصل والتطبيق مقفول (العملية الرئيسية بس، مش عملية البنك) */
public class App extends android.app.Application {
  @Override public void onCreate() { super.onCreate(); if (!getPackageName().equals(getProcessName())) return; watch(); try { Push.init(this); } catch (Exception e) { android.util.Log.w("SMPhone", "app " + e); } }
  /** التطبيق قدام المستخدم ولا في الخلفية (للتحديث التلقائي) */
  void watch() { registerActivityLifecycleCallbacks(new ActivityLifecycleCallbacks() {
    @Override public void onActivityStarted(android.app.Activity a) { Update.top = new java.lang.ref.WeakReference<>(a); Update.seen(true, a.getApplicationContext()); } @Override public void onActivityStopped(android.app.Activity a) { Update.seen(false, a.getApplicationContext()); }
    @Override public void onActivityCreated(android.app.Activity a, android.os.Bundle b) { } @Override public void onActivityResumed(android.app.Activity a) { Update.back(a); } @Override public void onActivityPaused(android.app.Activity a) { } @Override public void onActivitySaveInstanceState(android.app.Activity a, android.os.Bundle b) { } @Override public void onActivityDestroyed(android.app.Activity a) { }
  }); }
}

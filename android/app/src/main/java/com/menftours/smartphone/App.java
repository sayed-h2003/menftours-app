package com.menftours.smartphone;

/** بيجهّز Firebase قبل ما أي إشارة توصل والتطبيق مقفول (العملية الرئيسية بس، مش عملية البنك) */
public class App extends android.app.Application {
  @Override public void onCreate() { super.onCreate(); if (getPackageName().equals(getProcessName())) try { Push.init(this); } catch (Exception e) { android.util.Log.w("SMPhone", "app " + e); } }
}

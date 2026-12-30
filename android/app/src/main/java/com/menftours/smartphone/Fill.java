package com.menftours.smartphone;

import android.app.*; import android.app.assist.AssistStructure; import android.content.*; import android.os.*; import android.service.autofill.*; import android.text.InputType; import android.util.Log; import android.util.Pair; import android.view.View; import android.view.autofill.*; import android.widget.RemoteViews;
import java.util.*;

/** (0.1.11) خدمة الملء التلقائي: بترد على تطبيق البنك المختار بس. أي تطبيق تاني ⇒ ولا حاجة. الضغط على «دخول» دايماً من المستخدم. */
public class Fill extends AutofillService {
  @Override public void onFillRequest(FillRequest r, CancellationSignal s, FillCallback cb) {
    try {
      AssistStructure a = r.getFillContexts().get(r.getFillContexts().size() - 1).getStructure(); String pkg = a.getActivityComponent().getPackageName();
      if (!Bl.ours(this, pkg)) { cb.onSuccess(null); return; }
      Find f = new Find(); for (int i = 0; i < a.getWindowNodeCount(); i++) f.walk(a.getWindowNodeAt(i).getRootViewNode()); f.end(); Bl.One o = Bl.pick(); Log.i("SMPhone", "fill n=" + f.all.size() + " u=" + (f.user != null) + " p=" + (f.pass != null) + " pick=" + (o != null));
      if (f.user == null && f.pass == null) { cb.onSuccess(null); return; }
      Dataset.Builder d;
      if (o != null) d = set(this, o, f.user, f.pass);
      else {   // فتح تطبيق البنك من غير ما يختار شركة ⇒ يختار من هنا (بعد البصمة)
        RemoteViews v = row(this, "اختر الشركة…"); d = new Dataset.Builder(v); if (f.user != null) d.setValue(f.user, null, v); if (f.pass != null) d.setValue(f.pass, null, v);
        Intent i = new Intent(this, Bank.class).putExtra("pick", true).putExtra("u", f.user).putExtra("p", f.pass); d.setAuthentication(PendingIntent.getActivity(this, 71, i, PendingIntent.FLAG_CANCEL_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
      }
      cb.onSuccess(new FillResponse.Builder().addDataset(d.build()).build());
    } catch (Exception e) { Log.w("SMPhone", "fill " + e.getClass().getSimpleName()); cb.onSuccess(null); }
  }
  @Override public void onSaveRequest(SaveRequest r, SaveCallback cb) { cb.onSuccess(); }

  static RemoteViews row(Context c, String t) { RemoteViews v = new RemoteViews(c.getPackageName(), android.R.layout.simple_list_item_1); v.setTextViewText(android.R.id.text1, "🏦 " + t); return v; }
  static Dataset.Builder set(Context c, Bl.One o, AutofillId u, AutofillId p) { RemoteViews v = row(c, o.n); Dataset.Builder d = new Dataset.Builder(v); if (u != null) d.setValue(u, AutofillValue.forText(o.u), v); if (p != null) d.setValue(p, AutofillValue.forText(o.p), v); return d; }

  /** خانة كلمة السر بنوعها، واسم المستخدم = أقرب خانة نص قبلها */
  static final class Find {
    final List<Object[]> all = new ArrayList<>(); AutofillId user, pass;   // {id, isPass, isUser}
    void walk(AssistStructure.ViewNode n) {
      if (n.getVisibility() == View.VISIBLE) {
        String dom = n.getWebDomain(); boolean out = dom != null && !dom.isEmpty() && !dom.equals("banquemisr.com") && !dom.endsWith(".banquemisr.com");   // صفحة موقع تاني جوه التطبيق ⇒ لأ
        if (!out && n.getAutofillId() != null && n.getAutofillType() == View.AUTOFILL_TYPE_TEXT && n.isEnabled()) {
          int t = n.getInputType(), v = t & InputType.TYPE_MASK_VARIATION, k = t & InputType.TYPE_MASK_CLASS; String h = (n.getIdEntry() + " " + n.getHint() + " " + Arrays.toString(n.getAutofillHints())).toLowerCase(Locale.ROOT); boolean pw = k == InputType.TYPE_CLASS_TEXT && (v == InputType.TYPE_TEXT_VARIATION_PASSWORD || v == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD || v == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) || k == InputType.TYPE_CLASS_NUMBER && v == InputType.TYPE_NUMBER_VARIATION_PASSWORD || h.matches("(?s).*(password|passwd|كلمة (ال)?(مرور|سر)).*");
          if (n.getHtmlInfo() != null && n.getHtmlInfo().getAttributes() != null) for (Pair<String, String> x : n.getHtmlInfo().getAttributes()) if ("type".equals(x.first) && "password".equals(x.second)) pw = true;
          all.add(new Object[]{n.getAutofillId(), pw && !h.matches("(?s).*(otp|رمز التحقق).*"), !pw && h.matches("(?s).*(user|login|مستخدم).*")});
        }
        if (out) return;
      }
      for (int i = 0; i < n.getChildCount(); i++) walk(n.getChildAt(i));
    }
    void end() {
      for (int i = 0; i < all.size() && pass == null; i++) if ((boolean) all.get(i)[1]) { pass = (AutofillId) all.get(i)[0]; if (i > 0 && !(boolean) all.get(i - 1)[1]) user = (AutofillId) all.get(i - 1)[0]; }
      for (Object[] x : all) if ((boolean) x[2] && (user == null || pass == null)) { user = (AutofillId) x[0]; break; }
    }
  }
}

package com.menftours.smartphone;
import java.time.LocalDate; import java.util.*;
/** اختبار فهم كشف الحساب من غير أندرويد (بيانات مخترعة): javac -d /tmp/st Stmt.java StmtTest.java && java -cp /tmp/st com.menftours.smartphone.StmtTest */
public class StmtTest {
  static int bad; static final LocalDate NOW = LocalDate.of(2026, 12, 30);
  static void eq(String n, Object got, Object want) { boolean p = String.valueOf(got).equals(String.valueOf(want)); System.out.println((p ? "  ✔ " : "  ✖ ") + n + (p ? "" : "\n      جه: " + got + "\n      مطلوب: " + want)); if (!p) bad++; }
  static Stmt.Node n(String cls, int l, int t, int r, int b, Stmt.Node... k) { Stmt.Node o = new Stmt.Node(); o.cls = "android." + cls; o.l = l; o.t = t; o.r = r; o.b = b; o.kids.addAll(List.of(k)); return o; }
  static Stmt.Node t(String s, int l, int t, int r, int b) { Stmt.Node o = n("TextView", l, t, r, b); o.text = s; return o; }
  static Stmt.Node sc(Stmt.Node o) { o.scroll = true; return o; }
  static String am(String s) { Stmt.Got g = Stmt.parse(s, NOW, false); StringBuilder o = new StringBuilder(); if (g.date != null) o.append(g.date.d + "/" + g.date.m + "/" + g.date.y + " "); for (Stmt.Am a : g.am) o.append((a.sign < 0 ? "-" : a.sign > 0 ? "+" : "") + a.v.toPlainString() + a.cur + (a.kind > 0 ? "#" + a.kind : "") + (a.clash ? "!" : "") + " "); return o + "«" + g.rest + "»"; }
  static String s(Stmt.Tx x) { return x.date + "|" + x.desc + "|" + (x.amount == null ? "؟" : x.amount.toPlainString()) + x.cur + "|" + (x.dir < 0 ? "-" : x.dir > 0 ? "+" : "؟") + "|" + (x.balance == null ? "" : x.balance.toPlainString()) + (x.odd.isEmpty() ? "" : "|!" + x.odd); }
  static List<String> tx(Stmt.Acc a) { List<String> o = new ArrayList<>(); for (Stmt.Tx x : a.tx()) o.add(s(x)); return o; }
  static Stmt.Acc acc(Stmt.Node... p) { Stmt.Acc a = new Stmt.Acc(NOW); for (Stmt.Node x : p) a.add(x); return a; }

  // كارت: وصف + مبلغ / تاريخ + رصيد. السكرول = إزاحة بالبكسل، واللي برّه القايمة بيتقص زي أندرويد
  static final int H = 200, TOP = 500, BOT = 1700;
  static Stmt.Node clip(String s, int l, int t, int r, int b) { return b <= TOP || t >= BOT ? null : t(s, l, Math.max(t, TOP), r, Math.min(b, BOT)); }
  static Stmt.Node screen(List<String[]> d, int off, boolean flat) {
    Stmt.Node list = sc(n("ListView", 0, TOP, 1000, BOT)); for (int i = 0; i < d.size(); i++) { int y = TOP + i * H - off; String[] q = d.get(i); List<Stmt.Node> k = new ArrayList<>(); for (Stmt.Node x : new Stmt.Node[]{clip(q[0], 40, y + 20, 600, y + 70), clip(q[1], 700, y + 20, 960, y + 70), clip(q[2], 40, y + 90, 400, y + 130), clip(q[3], 600, y + 90, 960, y + 130)}) if (x != null) k.add(x);
      if (k.isEmpty()) continue; if (flat) list.kids.addAll(k); else { Stmt.Node c = n("LinearLayout", 0, Math.max(TOP, y), 1000, Math.min(BOT, y + H)); c.kids.addAll(k); list.kids.add(c); } }
    return n("FrameLayout", 0, 0, 1000, 1900, t("كشف الحساب", 300, 80, 700, 140), t("الرصيد المتاح", 600, 200, 960, 250), t("9,999.00 EGP", 40, 200, 400, 250), list, t("الرئيسية", 40, 1800, 200, 1850));
  }
  static List<String[]> data(int n) { List<String[]> o = new ArrayList<>(); for (int i = 0; i < n; i++) o.add(new String[]{"TEST SHOP " + i, (i % 3 == 0 ? "+" : "-") + String.format("%,d.%02d", 1000 + i * 7, i % 100) + " EGP", String.format("%02d Dec 2026", 1 + i % 28), "الرصيد: " + String.format("%,d.00", 50000 + i)}); return o; }
  static List<String> want(List<String[]> d) { List<String> o = new ArrayList<>(); for (String[] q : d) o.add(q[2].replace(" Dec ", "/12/") + "|" + q[0] + "|" + q[1].substring(1).replace(",", "").replace(" ", "") + "|" + q[1].charAt(0) + "|" + q[3].substring(8).replace(",", "")); return o; }

  public static void main(String[] z) {
    System.out.println("▶ خانة واحدة");
    eq("سالب + جنيه", am("-250.00 EGP"), "-250.00EGP «»"); eq("أرقام عربي", am("‏−١٬٢٥٠٫٧٥ ج.م"), "-1250.75EGP «»"); eq("إشارة بعد الرقم", am("250.00-"), "-250.00 «»"); eq("أقواس = سالب", am("(1,000.00)"), "-1000.00 «»"); eq("العملة قبل الإشارة", am("SAR +75.5"), "+75.5SAR «»"); eq("ريال", am("٣٠٠ ر.س"), "300SAR «»"); eq("دولار", am("$1,200.00"), "1200.00USD «»");
    eq("DR/CR", am("250.00 DR") + am("90.00 CR"), "250.00#2 «»90.00#3 «»"); eq("مدين / دائن", am("مدين: 250.00") + am("دائن 90.00"), "250.00#2 «»90.00#3 «»"); eq("رصيد جوه النص", am("Balance: 5,000.00") + am("الرصيد:5,000.00"), "5000.00#1 «»5000.00#1 «»"); eq("إشارة عكس الاسم ⇒ مش واضح", s(acc(n("F", 0, 0, 1000, 500, t("12/12/2026", 0, 0, 200, 40), t("+250.00 DR", 300, 0, 600, 40))).tx().get(0)), "12/12/2026||250.00|؟|");
    eq("مرجع ورقم موبايل ونسبة وكارت ⇒ مش مبالغ", am("REF 123456789") + am("+201001234567") + am("14.00%") + am("****1234") + am("INV-250.00"), "«REF 123456789»«+201001234567»«14.00%»«****1234»«INV-250.00»"); eq("شرطة فاصلة ⇒ من غير إشارة", am("POS - 250.00"), "250.00 «POS»"); eq("visa credit مش اتجاه", am("VISA CREDIT 250.00"), "250.00 «VISA CREDIT»");
    eq("تواريخ", am("12/12/2026") + am("2026-12-05") + am("٥ ديسمبر ٢٠٢٦") + am("05-Dec-26") + am("Dec 5, 2026") + am("5.12.2026 14:35") + am("الخميس، 5 أكتوبر 2026"), "12/12/2026 «»5/12/2026 «»5/12/2026 «»5/12/2026 «»5/12/2026 «»5/12/2026 «»5/10/2026 «»"); eq("أمس", am("أمس") + am("Today, 10:20 PM"), "29/12/2026 «»30/12/2026 «»"); eq("تاريخ غلط ⇒ نص", am("45/45/2026"), "«45/45/2026»"); eq("من غير سنة", am("5 Dec"), "5/12/0 «»"); eq("شهر بس مش تاريخ", am("December 2026"), "«December 2026»"); eq("تاريخ + نص + مبلغ في خانة", am("12 Dec 2026, POS TEST, -250.00 EGP, Balance 5,000.00"), "12/12/2026 -250.00EGP 5000.00#1 «POS TEST»");
    System.out.println("▶ كروت + سكرول"); for (boolean flat : new boolean[]{false, true}) {
      String w = flat ? " (من غير كروت)" : ""; List<String[]> d = data(25); List<String> all = want(d); eq("صفحة واحدة" + w, tx(acc(screen(d.subList(0, 6), 0, flat))), all.subList(0, 6));
      for (int step : new int[]{400, 730, 777, 800, 850}) { Stmt.Acc a = new Stmt.Acc(NOW); int max = 25 * H - (BOT - TOP); for (int o = 0; ; o = Math.min(max, o + step)) { a.add(screen(d, o, flat)); a.add(screen(d, o, flat)); if (o == max) break; } eq("نزول بخطوة " + step + w, tx(a), all); eq("  ومن غير تحذيرات", a.gaps + "," + a.twins, "0,0"); int k = a.size(); for (int o = max; o >= 0; o -= 390) a.add(screen(d, o, flat)); eq("  والرجوع لفوق ما بيكررش", a.size(), k); }
      Stmt.Acc up = new Stmt.Acc(NOW); for (int o = 3800; o > 0; o -= 700) up.add(screen(d, o, flat)); up.add(screen(d, 0, flat)); eq("طلوع لفوق" + w, tx(up), all);
      Stmt.Acc gp = acc(screen(d, 0, flat), screen(d, 3000, flat)); eq("قفزة كبيرة ⇒ تحذير فجوة" + w, gp.gaps, 1);
    }
    List<String[]> d = data(12); d.add(3, d.get(2)); d.add(9, d.get(8)); List<String> all = want(d); eq("متطابقتين في نفس القراءة بيفضلوا اتنين", tx(acc(screen(d.subList(0, 6), 0, false))), all.subList(0, 6)); for (int step : new int[]{390, 610, 777}) { Stmt.Acc a = new Stmt.Acc(NOW); int max = d.size() * H - (BOT - TOP); for (int o = 0; ; o = Math.min(max, o + step)) { a.add(screen(d, o, false)); if (o == max) break; } eq("ومع السكرول " + step, tx(a), all); }
    System.out.println("▶ أشكال تانية");
    Stmt.Node hd = n("Row", 0, 200, 1000, 250, t("الرصيد", 0, 200, 180, 250), t("دائن", 200, 200, 380, 250), t("مدين", 400, 200, 580, 250), t("البيان", 600, 200, 780, 250), t("التاريخ", 800, 200, 1000, 250));
    Stmt.Node tb = sc(n("Web", 0, 180, 1000, 1700, hd, n("Row", 0, 300, 1000, 350, t("5000", 0, 300, 180, 350), t("0.00", 200, 300, 380, 350), t("250", 400, 300, 580, 350), t("شراء تجريبي", 600, 300, 780, 350), t("25/12/2026", 800, 300, 1000, 350)), n("Row", 0, 400, 1000, 450, t("5,900.00", 0, 400, 180, 450), t("900.00", 200, 400, 380, 450), t("تحويل وارد", 600, 400, 780, 450), t("26/12/2026", 800, 400, 1000, 450))));
    eq("جدول بأعمدة مدين/دائن", tx(acc(tb)), "[25/12/2026|شراء تجريبي|250|-|5000, 26/12/2026|تحويل وارد|900.00|+|5900.00]");
    Stmt.Node day = sc(n("List", 0, 0, 1000, 1700, t("28 ديسمبر 2026", 700, 10, 980, 50), n("C", 0, 60, 1000, 150, t("متجر تجريبي", 500, 70, 980, 110), t("-50.00 ج.م", 20, 70, 300, 110)), n("C", 0, 160, 1000, 250, t("راتب تجريبي", 500, 170, 980, 210), t("+70.00 ج.م", 20, 170, 300, 210)), t("أمس", 700, 260, 980, 300), n("C", 0, 310, 1000, 400, t("رسوم", 500, 320, 980, 360), t("5.00 ج.م", 20, 320, 300, 360))));
    eq("عنوان اليوم فوق المعاملات، ومن غير إشارة ⇒ اتجاه «؟»", tx(acc(day)), "[28/12/2026|متجر تجريبي|50.00EGP|-|, 28/12/2026|راتب تجريبي|70.00EGP|+|, 29/12/2026|رسوم|5.00EGP|؟|]");
    eq("رقمين من غير أسماء ⇒ ما يتخمّنش", tx(acc(sc(n("L", 0, 0, 1000, 900, n("C", 0, 10, 1000, 90, t("25/12/2026", 700, 20, 980, 60), t("250.00", 400, 20, 600, 60), t("5,000.00", 20, 20, 300, 60)), n("C", 0, 110, 1000, 190, t("26/12/2026", 700, 120, 980, 160), t("9.00", 400, 120, 600, 160), t("5,009.00", 20, 120, 300, 160)))))), "[25/12/2026||؟|؟||!5000.00 ، 250.00, 26/12/2026||؟|؟||!5009.00 ، 9.00]");
    Stmt.Node us = sc(n("L", 0, 0, 1000, 900, n("C", 0, 10, 1000, 90, t("12/25/2026", 700, 20, 980, 60), t("-250.00", 400, 20, 600, 60)), n("C", 0, 110, 1000, 190, t("12/05/2026", 700, 120, 980, 160), t("-9.00", 400, 120, 600, 160)))); eq("شهر/يوم بيتعرف من باقي الصفحة", tx(acc(us)), "[25/12/2026||250.00|-|, 05/12/2026||9.00|-|]");
    Stmt.Acc hb = acc(n("F", 0, 0, 1000, 900, t("الرصيد المتاح", 600, 20, 960, 60), t("9,999.00 EGP", 20, 20, 400, 60), t("كلام غريب 77", 20, 100, 400, 140))); eq("الرصيد لوحده مش معاملة", tx(hb), "[]"); eq("واللي ما اتفهمش متعلّم عليه", hb.a.get(hb.a.size() - 1).ok, false);
    eq("نص مدموج في عنصر واحد بسطور", tx(acc(sc(n("L", 0, 0, 1000, 900, t("POS TEST\n12 Dec 2026\n-250.00 EGP", 20, 20, 980, 200), t("ATM TEST\n13 Dec 2026\n-90.00 EGP", 20, 220, 980, 400))))), "[12/12/2026|POS TEST|250.00EGP|-|, 13/12/2026|ATM TEST|90.00EGP|-|]");
    eq("الأب بيكرر نص ولاده ⇒ مرة واحدة", tx(acc(sc(n("L", 0, 0, 1000, 900, dup("POS TEST, 12 Dec 2026, -250.00 EGP", n("C", 0, 10, 1000, 90, t("POS TEST", 20, 20, 300, 60), t("12 Dec 2026", 320, 20, 600, 60), t("-250.00 EGP", 700, 20, 980, 60))), n("C", 0, 110, 1000, 190, t("X", 20, 120, 300, 160), t("13 Dec 2026", 320, 120, 600, 160), t("-1.00 EGP", 700, 120, 980, 160)))))), "[12/12/2026|POS TEST|250.00EGP|-|, 13/12/2026|X|1.00EGP|-|]");
    System.out.println("▶ عيّنة من غير بيانات"); eq("القناع", Stmt.mask("محمد أحمد: الرصيد ١٬٢٥٠٫٧٥ EGP — Carrefour 12 ديسمبر a.b@bank.com X12Y"), "س س: الرصيد 9,999.99 EGP - س 99 ديسمبر س.س@س.س س99س"); eq("العيّنة فيها الشكل ومفيهاش البيانات", Stmt.sample(screen(data(3), 0, false)).matches("(?s)(?=.*ListView\\*)(?=.*«س س 9»)(?!.*(?:TEST|SHOP|[0-8]»|1,0)).*"), true);
    System.out.println(bad == 0 ? "✔ تمام" : "✖ " + bad); System.exit(bad == 0 ? 0 : 1);
  }
  static Stmt.Node dup(String s, Stmt.Node o) { o.text = s; return o; }
}

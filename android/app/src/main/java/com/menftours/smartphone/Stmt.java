package com.menftours.smartphone;

import java.math.BigDecimal; import java.time.LocalDate; import java.util.*; import java.util.regex.*;

/** (0.1.13) فهم شاشة كشف الحساب: Java نقية من غير أندرويد (tools/phone/StmtTest.java). شجرة نصوص ⇒ سطور ⇒ دمج القراءات ⇒ معاملات.
 *  القاعدة: اللي مش واضح يفضل «؟» وما يتخمّنش. ما فيش هنا ملفات ولا شبكة ولا سجل. */
final class Stmt {
  static final class Node { String cls = "", text; int l, t, r, b; boolean scroll; final List<Node> kids = new ArrayList<>(); }
  static final class Cell { final String s; final int l, t, r, b; int col; Cell(String s, int l, int t, int r, int b) { this.s = s; this.l = l; this.t = t; this.r = r; this.b = b; } int cx() { return (l + r) / 2; } }
  /** item = رقم كارت المعاملة في الشجرة (0 = الشاشة من غير كروت) · gap = المسافة عن السطر اللي قبله · cut = على حد القايمة وممكن يكون ناقص · brk = قبله فجوة بين قراءتين */
  static final class Line { final List<Cell> cells = new ArrayList<>(); int item, gap, y; boolean cut, brk, ok; String key; String text() { StringBuilder o = new StringBuilder(); for (Cell c : cells) o.append(o.length() > 0 ? "  |  " : "").append(c.s); return o.toString(); } }
  static final class Page { final List<Line> list = new ArrayList<>(), rest = new ArrayList<>(); List<Cell> cols; boolean box; int t, b; }
  /** dir: 1- مدين · 1 دائن · 0 مش معروف */
  static final class Tx { String date = "", desc = "", cur = "", odd = ""; BigDecimal amount, balance; int dir; boolean ok() { return amount != null && dir != 0 && !date.isEmpty() && !date.contains("؟") && odd.isEmpty(); } }

  // ───── النصوص والأرقام والتواريخ
  static final int BAL = 1, DEB = 2, CRE = 3, AMT = 4, DAT = 5, DES = 6;
  static String norm(String s) {
    StringBuilder o = new StringBuilder(); for (int i = 0; i < s.length(); i++) { char c = s.charAt(i);
      if (Character.isDigit(c)) o.append((char) ('0' + Character.digit(c, 10))); else if (c == '٫') o.append('.'); else if (c == '٬') o.append(','); else if (c == '−' || c == '–' || c == '—' || c == '‑' || c == '﹣' || c == '-') o.append('-'); else if (c == '+') o.append('+');
      else if (Character.getType(c) == Character.FORMAT || c == '\u0640') continue; else o.append(Character.isWhitespace(c) || Character.isSpaceChar(c) ? ' ' : c); }
    return o.toString().replaceAll(" +", " ").trim();
  }
  /** نفس الطول بالظبط: حروف صغيرة وهمزات موحّدة */
  static String fold(String s) { char[] a = s.toCharArray(); for (int i = 0; i < a.length; i++) a[i] = a[i] == 'أ' || a[i] == 'إ' || a[i] == 'آ' ? 'ا' : a[i] == 'ى' ? 'ي' : a[i] == 'ة' ? 'ه' : Character.toLowerCase(a[i]); return new String(a); }
  private static final Map<String, Integer> MON = new LinkedHashMap<>();
  static { String[] m = {"january,jan,يناير", "february,feb,فبراير", "march,mar,مارس", "april,apr,ابريل", "may,مايو", "june,jun,يونيو,يونيه", "july,jul,يوليو,يوليه", "august,aug,اغسطس", "september,sept,sep,سبتمبر", "october,oct,اكتوبر", "november,nov,نوفمبر", "december,dec,ديسمبر"}; for (int i = 0; i < 12; i++) for (String w : m[i].split(",")) MON.put(w, i + 1); }
  private static final String M = "(" + String.join("|", MON.keySet()) + ")(?!\\p{L})";
  private static final Pattern D1 = Pattern.compile("(?<![\\p{L}\\d/.\\-])(\\d{1,4})([/.\\-])(\\d{1,2})\\2(\\d{4}|\\d{1,2})(?!\\d|[/.\\-]\\d)"),
    D2 = Pattern.compile("(?<![\\p{L}\\d/.,:\\-])(\\d{1,2})(?:st|nd|rd|th)?[ \\-/.]{0,2}(?:من )?" + M + "(?:[ \\-/.,]{0,2}(\\d{4}|\\d{2})(?!\\d|[:.,]\\d))?"),
    D3 = Pattern.compile("(?<![\\p{L}\\d])" + M + "[ .]{0,2}(\\d{1,2})(?!\\d|[:.,]\\d)(?:,? (\\d{4})(?!\\d))?"),
    TIME = Pattern.compile("(?<!\\d)\\d{1,2}:\\d{2}(?::\\d{2})?(?: ?(?:am|pm|ص|م)(?!\\p{L}))?"),
    DAY = Pattern.compile("(?<!\\p{L})(?:ال)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat|احد|اثنين|ثلاثاء|اربعاء|خميس|جمعه|سبت)(?!\\p{L})"),
    REL = Pattern.compile("^[ ,،]*(?:(اليوم|today)|(امس|yesterday))[ ,،]*$");
  static final class Dt { int y, m, d; boolean swap; }   // swap = يوم/شهر أو شهر/يوم (الاتنين ينفعوا)
  private static Dt dt(int y, int m, int d) { Dt o = new Dt(); o.y = y; o.m = m; o.d = d; if (m < 1 || m > 12 || d < 1 || d > (m == 2 ? 29 : m == 4 || m == 6 || m == 9 || m == 11 ? 30 : 31)) return null; return o; }

  private static final String CUR = "(?:egp|e£|l\\.?e\\.?|ج\\.? ?م\\.?|جنيه(?: مصري)?|sar|sr|ر\\.? ?س\\.?|ريال(?: سعودي)?|﷼|usd|us\\$|\\$|دولار(?: امريكي)?|eur|€|يورو|gbp|£|aed|kwd)";
  private static final Pattern NUM = Pattern.compile("(?<![\\p{L}\\p{N}.,/#*_+\\-])(?<!\\p{N}:)(?<s1>[\\-+(])?(?<w> ?)(?:(?<c1>" + CUR + ") ?)?(?<s2>[\\-+])?(?<n>(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,3})?)(?![\\p{N}%]|[.,/:\\-]\\p{N})(?<s3>\\)|[\\-+](?![\\p{L}\\p{N}]))?(?: ?(?<c2>" + CUR + ")(?!\\p{L}))?");
  private static final String LB = "(?:(?:ال)?رصيد(?: (?:ال)?(?:متاح|حالي|بعد العمليه|بعد المعامله|الدفتري))?|(?:available |running |closing |current |ledger )?balance|bal\\.?)", LD = "(?:(?:ال)?مدين|debit|dr\\.?)", LC = "(?:(?:ال)?دائن|credit|cr\\.?)", LA = "(?:(?:ال)?مبلغ|(?:ال)?قيمه|amount|value)";
  private static final Pattern PB = Pattern.compile("(?:^|[^\\p{L}])" + LB + " ?:? ?$"), PD = Pattern.compile("(?:^|[|,،·:]) ?" + LD + " ?:? ?$"), PC = Pattern.compile("(?:^|[|,،·:]) ?" + LC + " ?:? ?$"), PA = Pattern.compile("(?:^|[|,،·:]) ?" + LA + " ?:? ?$"), QD = Pattern.compile("^ ?" + LD + "(?!\\p{L})"), QC = Pattern.compile("^ ?" + LC + "(?!\\p{L}| card)");
  static int label(String f) { f = f.replaceAll("^[ :.]+|[ :]+$", ""); return f.matches(LB) ? BAL : f.matches(LD) ? DEB : f.matches(LC) ? CRE : f.matches(LA) ? AMT : f.matches("(?:ال)?تاريخ(?: (?:العمليه|المعامله|القيد|الحركه))?|(?:value |posting |transaction )?date") ? DAT : f.matches("(?:ال)?(?:وصف|بيان|تفاصيل)(?: (?:العمليه|المعامله|الحركه))?|description|details|narration|particulars") ? DES : 0; }

  static final class Am { BigDecimal v; int sign, kind; String cur = ""; boolean clash; }
  static final class Got { Dt date; final List<Am> am = new ArrayList<>(); String rest = ""; int label; }
  /** نص خانة واحدة ⇒ تاريخ + مبالغ + الباقي. loose = الخانة تحت عمود مبلغ ⇒ رقم صحيح من غير كسور مقبول */
  static Got parse(String raw, LocalDate now, boolean loose) {
    Got g = new Got(); String s = norm(raw), f = fold(s); boolean[] dead = new boolean[s.length()];
    Matcher m = D1.matcher(f); while (m.find()) { Dt o = d1(m.group(1), m.group(3), m.group(4), now); if (o == null) continue; if (g.date == null) g.date = o; f = kill(f, dead, m.start(), m.end()); }
    m = D2.matcher(f); while (m.find()) { Dt o = dt(yr(m.group(3)), MON.get(m.group(2)), Integer.parseInt(m.group(1))); if (o == null) continue; if (g.date == null) g.date = o; f = kill(f, dead, m.start(), m.end()); }
    m = D3.matcher(f); while (m.find()) { Dt o = dt(yr(m.group(3)), MON.get(m.group(1)), Integer.parseInt(m.group(2))); if (o == null) continue; if (g.date == null) g.date = o; f = kill(f, dead, m.start(), m.end()); }
    m = TIME.matcher(f); while (m.find()) f = kill(f, dead, m.start(), m.end());
    m = REL.matcher(f); if (g.date == null && m.find()) { LocalDate z = m.group(1) != null ? now : now.minusDays(1); g.date = dt(z.getYear(), z.getMonthValue(), z.getDayOfMonth()); f = kill(f, dead, 0, f.length()); }
    if (g.date != null) { m = DAY.matcher(f); while (m.find()) f = kill(f, dead, m.start(), m.end()); }
    String src = f; m = NUM.matcher(src); int from = 0;
    while (m.find()) {
      String n = m.group("n"), c = m.group("c1") != null ? m.group("c1") : m.group("c2"), s1 = m.group("s1"), s2 = m.group("s2"), s3 = m.group("s3"); int dot = n.indexOf('.'); boolean whole = loose && src.substring(0, m.start()).trim().isEmpty() && src.substring(m.end()).trim().isEmpty();
      if (!(dot >= 0 && n.length() - dot > 2 || n.indexOf(',') > 0 && dot < 0 || c != null || whole)) continue;
      Am a = new Am(); a.v = new BigDecimal(n.replace(",", "")); a.cur = c == null ? "" : cur(c); String pre = src.substring(from, m.start()), post = src.substring(m.end());
      boolean paren = "(".equals(s1) && ")".equals(s3); if ("(".equals(s1)) s1 = null; if (")".equals(s3)) s3 = null;
      if (s1 != null && !m.group("w").isEmpty() && !pre.trim().isEmpty()) s1 = null;   // «نص - 250.00»: شرطة فاصلة أو سالب؟ مش واضح
      int neg = 0, pos = 0; for (String z : new String[]{s1, s2, s3}) if ("-".equals(z)) neg = 1; else if ("+".equals(z)) pos = 1; if (paren) neg = 1; a.sign = neg + pos == 1 ? pos - neg : 0; a.clash = neg + pos == 2;
      Matcher q; int x = m.start(), y = m.end();
      if ((q = PB.matcher(pre)).find()) { a.kind = BAL; x = from + q.start(); } else if ((q = PD.matcher(pre)).find()) { a.kind = DEB; x = from + q.start(); } else if ((q = PC.matcher(pre)).find()) { a.kind = CRE; x = from + q.start(); } else if ((q = PA.matcher(pre)).find()) { a.kind = AMT; x = from + q.start(); }
      if (a.kind != BAL) { int k = (q = QD.matcher(post)).find() ? DEB : (q = QC.matcher(post)).find() ? CRE : 0; if (k != 0) { if ((a.kind == DEB || a.kind == CRE) && a.kind != k) a.clash = true; a.kind = k; y = m.end() + q.end(); } }
      g.am.add(a); f = kill(f, dead, x, y); from = y; if (y > m.end()) m.region(y, src.length());
    }
    StringBuilder o = new StringBuilder(); for (int i = 0; i < s.length(); i++) o.append(dead[i] ? ' ' : s.charAt(i)); g.rest = o.toString().replaceAll(" +", " ").replaceAll("^[ ,،|·:\\-/]+|[ ,،|·:\\-/]+$", ""); g.label = label(fold(g.rest)); return g;
  }
  private static String kill(String f, boolean[] dead, int a, int b) { char[] c = f.toCharArray(); for (int i = a; i < b; i++) { c[i] = ' '; dead[i] = true; } return new String(c); }
  private static int yr(String y) { return y == null ? 0 : y.length() == 2 ? 2000 + Integer.parseInt(y) : Integer.parseInt(y); }
  private static Dt d1(String a, String b, String c, LocalDate now) {
    int x = Integer.parseInt(a), y = Integer.parseInt(b), z = Integer.parseInt(c); if (a.length() == 3) return null; if (a.length() == 4) return c.length() > 2 ? null : dt(x, y, z); if (c.length() == 1) return null;
    int yy = yr(c); if (c.length() == 2 && (yy > now.getYear() + 1 || yy < now.getYear() - 15)) return dt(2000 + x, y, z); Dt o = dt(yy, y, x), w = dt(yy, x, y); if (o == null) return w; o.swap = w != null && x != y; return o;
  }
  private static String cur(String c) { return c.matches("sar|sr|ر.*|﷼") ? "SAR" : c.matches("usd|us\\$|\\$|دولار.*") ? "USD" : c.matches("eur|€|يورو") ? "EUR" : c.matches("gbp|£") ? "GBP" : c.matches("aed") ? "AED" : c.matches("kwd") ? "KWD" : "EGP"; }

  // ───── شجرة الشاشة ⇒ سطور
  private static void cells(Node n, List<Cell> o) {
    int z = o.size(); for (Node k : n.kids) cells(k, o); String t = n.text == null ? "" : n.text.trim(); if (t.isEmpty()) return;
    if (o.size() > z) { StringBuilder j = new StringBuilder(); for (Cell c : o.subList(z, o.size())) j.append(c.s); String own = norm(t).replaceAll("[ ,،]", ""); if (j.toString().replaceAll("[ ,،]", "").contains(own)) return; }   // الأب بيكرّر نص ولاده
    String[] p = t.split("[\\r\\n]+"); int h = Math.max(1, (n.b - n.t) / p.length); List<Cell> own = new ArrayList<>(); for (int i = 0; i < p.length; i++) if (!norm(p[i]).isEmpty()) own.add(new Cell(norm(p[i]), n.l, n.t + i * h, n.r, p.length == 1 ? n.b : n.t + (i + 1) * h)); o.addAll(z, own);
  }
  private static List<Cell> cells(Node n) { List<Cell> o = new ArrayList<>(); cells(n, o); return o; }
  private static int[] count(Node n, LocalDate now) { int a = 0, d = 0, c = 0, bal = 0; for (Cell x : cells(n)) { Got g = parse(x.s, now, false); c++; if (g.date != null) d++; for (Am m : g.am) if (m.kind == BAL) bal++; else a++; if (g.label == BAL) bal++; } return new int[]{a, d, c, bal}; }
  private static void scrolls(Node n, List<Node> o) { for (Node k : n.kids) scrolls(k, o); if (n.scroll) o.add(n); }   // الأعمق الأول
  private static List<Node> full(Node n) { List<Node> o = new ArrayList<>(); for (Node k : n.kids) if (!cells(k).isEmpty()) o.add(k); return o; }
  private static void split(Node n, boolean top, LocalDate now, List<List<Cell>> o) {
    List<Node> k = full(n); if (k.size() == 1) { split(k.get(0), top, now, o); return; } boolean deep = false; for (Node x : k) if (cells(x).size() > 1) deep = true;
    if (k.isEmpty() || !deep) { if (!top) o.add(cells(n)); else { List<Cell> c = cells(n); c.add(null); o.add(c); } return; }   // null = من غير كروت ⇒ التقسيم بالمسافات بعد الدمج
    if (!top) { int[] c = count(n, now); int twin = 0; for (Node x : k) { int[] q = count(x, now); if (q[0] > 0 && q[2] > 1 && q[1] == 0 && q[3] == 0) twin++; } if (c[1] <= 1 && c[0] <= 3 && c[2] <= 12 && twin < 2) { o.add(cells(n)); return; } }
    for (Node x : k) split(x, false, now, o);
  }
  private static List<Line> lines(List<Cell> c) {
    c = new ArrayList<>(c); c.sort(Comparator.comparingInt((Cell x) -> x.t).thenComparingInt(x -> x.l)); List<Line> o = new ArrayList<>(); int top = 0, bot = 0; Line n = null;
    for (Cell x : c) { int ov = Math.min(bot, x.b) - Math.max(top, x.t); if (n == null || ov * 2 < Math.min(bot - top, x.b - x.t) || ov <= 0) { Line w = new Line(); w.gap = n == null ? 0 : Math.max(0, x.t - bot); w.y = x.t; o.add(n = w); top = x.t; bot = x.b; } n.cells.add(x); bot = Math.max(bot, x.b); }
    for (Line z : o) { z.cells.sort(Comparator.comparingInt((Cell x) -> x.l).thenComparingInt(x -> x.t)); join(z.cells); StringBuilder k = new StringBuilder(); for (Cell x : z.cells) k.append(x.s).append('\u0001'); z.key = k.toString(); } return o;
  }
  private static final Pattern PC1 = Pattern.compile("^" + CUR + "$"), PN1 = Pattern.compile("^[\\-+(]? ?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,3})?[)\\-+]?$");
  /** العملة في خانة لوحدها جنب الرقم ⇒ خانة واحدة «‎-150 EGP». لازم تكون لازقة فيه، ومفيش غير رقم واحد ملاصق */
  private static void join(List<Cell> c) {
    for (int i = 0; i < c.size(); i++) { Cell u = c.get(i); if (!PC1.matcher(fold(u.s)).find()) continue; int at = -1; for (int j : new int[]{i - 1, i + 1}) if (j >= 0 && j < c.size() && PN1.matcher(c.get(j).s).find()) at = at == -1 ? j : -2; if (at < 0) continue;
      Cell n = c.get(at); if (Math.max(n.l - u.r, u.l - n.r) > Math.max(u.b - u.t, n.b - n.t)) continue; c.set(at, new Cell(n.s + " " + u.s, Math.min(n.l, u.l), Math.min(n.t, u.t), Math.max(n.r, u.r), Math.max(n.b, u.b))); c.remove(i); i--; }
  }
  private static void edge(Node n, int[] e) { if (n.kids.isEmpty()) { if (n.b > n.t) { e[0] = Math.min(e[0], n.t); e[1] = Math.max(e[1], n.b); } } else for (Node k : n.kids) edge(k, e); }
  private static List<Cell> heads(Line n) { List<Cell> o = new ArrayList<>(); boolean amt = false; for (Cell c : n.cells) { int k = label(fold(c.s)); if (k != 0) { Cell h = new Cell(c.s, c.l, c.t, c.r, c.b); h.col = k; o.add(h); amt |= k <= AMT; } } return o.size() >= 3 && amt ? o : null; }
  static Page page(Node root, List<Cell> cols, LocalDate now) {
    Page p = new Page(); List<Node> sc = new ArrayList<>(); scrolls(root, sc); int max = 0; Map<Node, Integer> am = new IdentityHashMap<>(); for (Node s : sc) { int a = count(s, now)[0]; am.put(s, a); max = Math.max(max, a); }
    Node box = null; if (max > 0) for (Node s : sc) if (am.get(s) * 10 >= max * 6) { box = s; break; } p.box = box != null;
    List<List<Cell>> it = new ArrayList<>(); split(box == null ? root : box, true, now, it); it.removeIf(x -> x.isEmpty() || x.size() == 1 && x.get(0) == null);
    it.sort(Comparator.comparingInt(x -> { int t = Integer.MAX_VALUE; for (Cell c : x) if (c != null) t = Math.min(t, c.t); return t; }));
    int[] e = {Integer.MAX_VALUE, 0}; if (box != null) { e[0] = box.t; e[1] = box.b; } else edge(root, e); p.t = e[0]; p.b = e[1];   // تطبيق مش معلن إن القايمة بتتحرك ⇒ حدها أول وآخر عنصر ظاهر
    int id = 0; for (List<Cell> x : it) { boolean flat = x.remove(null); id++; for (Line n : lines(x)) { n.item = flat ? 0 : id; if (box != null || !flat) for (Cell c : n.cells) if (c.t <= e[0] + 1 || c.b >= e[1] - 1) n.cut = true; p.list.add(n); } }
    if (box != null) { List<Cell> out = new ArrayList<>(); outside(root, box, out); p.rest.addAll(lines(out)); }
    for (Line n : p.rest) if (heads(n) != null) p.cols = heads(n); for (Line n : p.list) if (p.cols == null) p.cols = heads(n); if (p.cols == null) p.cols = cols;
    if (p.cols != null) for (Line n : p.list) if (heads(n) == null && n.cells.size() > 2) { int[] used = new int[8]; for (Cell c : n.cells) { Cell best = null; int bd = 0; for (Cell h : p.cols) { int d = Math.min(Math.abs(h.cx() - c.cx()), Math.min(Math.abs(h.l - c.l), Math.abs(h.r - c.r))); if (best == null || d < bd) { best = h; bd = d; } } c.col = best.col; used[best.col]++; } for (Cell c : n.cells) if (used[c.col] > 1) c.col = 0; }
    return p;
  }
  private static void outside(Node n, Node box, List<Cell> o) { if (n == box) return; if (has(n, box)) { for (Node k : n.kids) outside(k, box, o); return; } cells(n, o); }
  private static boolean has(Node n, Node b) { if (n == b) return true; for (Node k : n.kids) if (has(k, b)) return true; return false; }

  // ───── دمج القراءات
  static final int EMPTY = -1, SAME = 0, ADDED = 1, GAP = 2;
  static final class Acc {
    final List<Line> a = new ArrayList<>(), rest = new ArrayList<>(); private List<Line> prev = new ArrayList<>(); private List<Cell> cols; private int ids; int gaps, twins, reads, top, bot; final LocalDate now; Acc(LocalDate now) { this.now = now; }
    int size() { return a.size(); }
    int add(Node root) { Page p = page(root, cols, now); cols = p.cols; top = p.t; bot = p.b; return add(p); }
    private int add(Page p) {
      List<Line> b = new ArrayList<>(p.list), was = prev; if (b.isEmpty()) return EMPTY; reads++; prev = new ArrayList<>(b); for (Line n : p.rest) side(n);
      if (a.isEmpty()) { put(a.size(), b, new HashMap<>()); return ADDED; } if (same(b, was)) return SAME;
      if (!p.box) {   // من غير قايمة معروفة: العنوان والشريط السفلي ثابتين في نفس المكان
        int t = 0; while (t < b.size() && t < was.size() && fixed(b.get(t), was.get(t))) t++; b = new ArrayList<>(b.subList(t, b.size()));
        for (int e = was.size() - 1; !b.isEmpty() && e >= 0 && fixed(b.get(b.size() - 1), was.get(e)); e--) { Line x = b.remove(b.size() - 1); if (!a.isEmpty() && a.get(a.size() - 1).key.equals(x.key)) a.remove(a.size() - 1); side(x); } if (b.isEmpty()) return SAME;
      }
      int b0 = 0, b1 = b.size(), a0 = 0, a1 = a.size(); while (b0 < b1 && b.get(b0).cut) b0++; while (b1 > b0 && b.get(b1 - 1).cut) b1--; while (a0 < a1 && a.get(a0).cut) a0++; while (a1 > a0 && a.get(a1 - 1).cut) a1--;
      Set<String> have = new HashSet<>(); for (Line n : a) have.add(n.key); int best = 0, at = 0, sk = 0; boolean twin = false;
      for (int k = 0; k <= 3 && b0 + k < b1 && (k == 0 || have.contains(b.get(b0 + k - 1).key)); k++) {   // k = عنوان ثابت أعلى القايمة
        int o = b0 + k, n = b1 - o, hits = 0; for (int s = a0 - n + 1; s < a1; s++) { int f = Math.max(a0, s), t = Math.min(a1, s + n), c = 0; while (f + c < t && a.get(f + c).key.equals(b.get(o + f + c - s).key)) c++; if (f + c < t || !solid(a.subList(f, t))) continue; hits++; if (c > best) { best = c; at = s; sk = o; } } if (hits > 1) twin = true; if (best > 0) break;
      }
      if (best == 0) { b.get(0).brk = true; gaps++; put(a.size(), b, new HashMap<>()); return GAP; }
      if (twin) twins++; Map<Integer, Integer> map = new HashMap<>(); for (int i = sk; i < b1; i++) { int j = at + i - sk; if (j < a0 || j >= a1) continue; if (a.get(j).gap == 0) a.get(j).gap = b.get(i).gap; if (b.get(i).item != 0) map.put(b.get(i).item, a.get(j).item); }
      int end = at + b1 - sk; List<Line> head = at < a0 ? new ArrayList<>(b.subList(sk == b0 ? 0 : sk, sk + a0 - at)) : new ArrayList<>(), tail = end > a1 ? new ArrayList<>(b.subList(sk + a1 - at, b.size())) : end == a1 && a1 == a.size() ? new ArrayList<>(b.subList(b1, b.size())) : new ArrayList<>();
      if (!tail.isEmpty()) { while (a.size() > a1) a.remove(a.size() - 1); put(a.size(), tail, map); } if (!head.isEmpty()) { for (int i = 0; i < a0; i++) a.remove(0); put(0, head, map); } return head.isEmpty() && tail.isEmpty() ? SAME : ADDED;
    }
    private void put(int i, List<Line> l, Map<Integer, Integer> map) { for (Line n : l) if (n.item != 0) n.item = map.computeIfAbsent(n.item, z -> ++ids); a.addAll(i, l); }
    private void side(Line n) { for (Line x : rest) if (x.key.equals(n.key)) return; rest.add(n); }
    private boolean amount(Line n) { for (Cell c : n.cells) if (!parse(c.s, now, false).am.isEmpty()) return true; return false; }
    private boolean fixed(Line x, Line y) { return x.key.equals(y.key) && Math.abs(x.y - y.y) < 3 && !amount(x); }
    private boolean same(List<Line> x, List<Line> y) { if (x.size() != y.size()) return false; for (int i = 0; i < x.size(); i++) if (!x.get(i).key.equals(y.get(i).key) || Math.abs(x.get(i).y - y.get(i).y) > 2) return false; return true; }
    /** تداخل حقيقي بين صفحتين: مبلغ + تاريخ، أو 3 سطور فيهم مبلغ. أقل من كده صدفة ممكنة */
    private boolean solid(List<Line> l) { boolean m = false, d = false; for (Line n : l) for (Cell c : n.cells) { Got g = parse(c.s, now, false); m |= !g.am.isEmpty(); d |= g.date != null; } return m && (d || l.size() >= 3); }

    // ───── السطور ⇒ معاملات
    private List<List<Line>> blocks() {
      List<List<Line>> o = new ArrayList<>(); for (int i = 0; i < a.size(); ) { int j = i + 1; while (j < a.size() && a.get(j).item == a.get(i).item && !a.get(j).brk) j++; if (a.get(i).item != 0) o.add(new ArrayList<>(a.subList(i, j))); else flat(a.subList(i, j), o); i = j; } return o;
    }
    private boolean main(Line n) { if (heads(n) != null) return false; for (Cell c : n.cells) for (Am m : parse(c.s, now, c.col > 0 && c.col <= AMT).am) if (m.kind != BAL && c.col != BAL) return true; return false; }
    /** من غير كروت: الحد بين معاملتين = أكبر مسافة واضحة بينهم. مش واضحة ⇒ السطور اللي في النص تفضل لوحدها */
    private void flat(List<Line> l, List<List<Line>> o) {
      List<Integer> an = new ArrayList<>(); for (int i = 0; i < l.size(); i++) if (main(l.get(i))) an.add(i); if (an.isEmpty()) { for (Line n : l) o.add(new ArrayList<>(Collections.singletonList(n))); return; }
      TreeSet<Integer> cut = new TreeSet<>(); int typ = 0;
      for (int k = 0; k + 1 < an.size(); k++) { int x = an.get(k), y = an.get(k + 1), hi = 0, at = -1, nx = 0; if (y == x + 1) { cut.add(y); continue; } for (int i = x + 1; i <= y; i++) { int g = l.get(i).gap; if (g > hi) { nx = hi; hi = g; at = i; } else nx = Math.max(nx, g); } if (at > 0 && hi * 2 >= nx * 3 && hi > nx + 2) { cut.add(at); typ = typ == 0 ? hi : Math.min(typ, hi); } else for (int i = x + 1; i <= y; i++) cut.add(i); }
      for (int i = an.get(0); i > 0; i--) if (typ == 0 || l.get(i).gap * 10 >= typ * 8) { cut.add(i); if (typ > 0) break; } for (int i = an.get(an.size() - 1) + 1; i < l.size(); i++) if (typ == 0 || l.get(i).gap * 10 >= typ * 8) cut.add(i);
      int s = 0; for (int c : cut) { if (c > s) o.add(new ArrayList<>(l.subList(s, c))); s = c; } o.add(new ArrayList<>(l.subList(s, l.size())));
    }
    List<Tx> tx() {
      boolean dm = false, md = false; for (Line n : a) for (Cell c : n.cells) { Matcher m = D1.matcher(fold(c.s)); while (m.find()) if (m.group(1).length() < 3) { int x = Integer.parseInt(m.group(1)), y = Integer.parseInt(m.group(3)); if (x > 12 && y <= 12) dm = true; if (y > 12 && x <= 12) md = true; } }
      List<Tx> o = new ArrayList<>(); Dt hdr = null;
      for (List<Line> bl : blocks()) {
        if (bl.get(0).brk) hdr = null; if (bl.size() == 1 && heads(bl.get(0)) != null) { bl.get(0).ok = true; continue; }
        List<Cell> cs = new ArrayList<>(); List<Got> gs = new ArrayList<>(); List<Integer> row = new ArrayList<>(); int li = 0; for (Line n : bl) { for (Cell c : n.cells) { cs.add(c); gs.add(parse(c.s, now, c.col > 0 && c.col <= AMT)); row.add(li); } li++; }
        Dt d = null; boolean two = false; List<Am> am = new ArrayList<>(); StringBuilder ds = new StringBuilder(); int dirL = 0;
        for (int i = 0; i < cs.size(); i++) { Got g = gs.get(i); Cell c = cs.get(i); if (g.date != null) { if (d == null) d = g.date; else if (d.y != g.date.y || d.m != g.date.m || d.d != g.date.d) two = two || c.col != DAT; }
          for (Am m : g.am) if (m.kind == 0 && c.col > 0 && c.col <= AMT) m.kind = c.col;
          if (g.am.isEmpty() && g.label > 0 && g.label <= AMT) { Am t = near(i, cs, gs, row); if (t != null && t.kind == 0) t.kind = g.label; else if (g.label == DEB || g.label == CRE) dirL = dirL == 0 || dirL == g.label ? g.label : -1; } }
        for (int i = 0; i < cs.size(); i++) { Got g = gs.get(i); am.addAll(g.am); if (g.label == 0 && !g.rest.isEmpty()) ds.append(ds.length() > 0 ? " · " : "").append(g.rest); }
        List<Am> un = new ArrayList<>(), mv = new ArrayList<>(), ba = new ArrayList<>(); for (Am m : am) (m.kind == 0 ? un : m.kind == BAL ? ba : mv).add(m);
        if (mv.size() > 1) mv.removeIf(m -> m.v.signum() == 0);   // عمودين مدين/دائن وواحد منهم صفر
        if (mv.isEmpty() && un.isEmpty()) { if (am.isEmpty() && d != null && ds.length() == 0) { hdr = d; for (Line n : bl) n.ok = true; } else if (am.isEmpty() && d == null) for (Line n : bl) { boolean q = true; for (Cell c : n.cells) q &= label(fold(c.s)) != 0; n.ok = q; } continue; }
        Tx t = new Tx(); t.desc = ds.toString(); Am pick = null; if (mv.size() == 1) pick = mv.get(0); else if (mv.isEmpty() && un.size() == 1) pick = un.remove(0); else if (mv.isEmpty()) { Am sg = null; int c = 0; for (Am m : un) if (m.sign != 0) { sg = m; c++; } if (c == 1) { pick = sg; un.remove(sg); } }
        StringBuilder odd = new StringBuilder(); for (Am m : un) odd.append(odd.length() > 0 ? " ، " : "").append(m.v.toPlainString()); if (pick == null) for (Am m : mv) odd.append(odd.length() > 0 ? " ، " : "").append(m.v.toPlainString());
        if (pick != null) { t.amount = pick.v; t.cur = pick.cur; int k = pick.kind == DEB ? -1 : pick.kind == CRE ? 1 : dirL == DEB ? -1 : dirL == CRE ? 1 : 0; t.dir = pick.clash || dirL == -1 ? 0 : k == 0 ? pick.sign : pick.sign == 0 || pick.sign == k ? k : 0; }
        if (ba.size() == 1) { t.balance = ba.get(0).sign < 0 ? ba.get(0).v.negate() : ba.get(0).v; if (t.cur.isEmpty()) t.cur = ba.get(0).cur; } else for (Am m : ba) odd.append(odd.length() > 0 ? " ، " : "").append(m.v.toPlainString());
        if (d == null) d = hdr; else if (bl.size() > 1 && !two && day(bl.get(0))) hdr = d;   /* التاريخ سطر لوحده فوق أول معاملة في اليوم ⇒ لباقي معاملات اليوم */ t.date = two || d == null ? "" : show(d, dm, md); t.odd = odd.toString(); o.add(t); for (Line n : bl) n.ok = t.ok();
      }
      return o;
    }
    private boolean day(Line n) { for (Cell c : n.cells) { Got g = parse(c.s, now, false); if (g.date == null || !g.am.isEmpty() || !g.rest.isEmpty()) return false; } return true; }
    private Am near(int i, List<Cell> cs, List<Got> gs, List<Integer> row) {   // اسم الخانة ⇒ المبلغ اللي جنبه في نفس السطر، أو اللي تحته في السطر اللي بعده
      for (int up = 0; up < 2; up++) { Am o = null; int best = 0; boolean tie = false; for (int j = 0; j < cs.size(); j++) if (row.get(j) == row.get(i) + up && gs.get(j).am.size() == 1) { int d = up == 0 ? Math.max(cs.get(j).l - cs.get(i).r, cs.get(i).l - cs.get(j).r) : Math.abs(cs.get(j).cx() - cs.get(i).cx()); if (o == null || d < best) { o = gs.get(j).am.get(0); best = d; tie = false; } else if (d == best) tie = true; } if (o != null) return tie ? null : o; } return null;
    }
    private static String show(Dt d, boolean dm, boolean md) { int x = d.d, m = d.m; if (d.swap && md) { if (dm) return "؟"; x = d.m; m = d.d; } return String.format(Locale.ROOT, "%02d/%02d/", x, m) + (d.y == 0 ? "؟" : String.valueOf(d.y)); }
  }

  // ───── عيّنة من غير بيانات: نوع العنصر ومكانه، كل رقم = 9، وكل كلمة برّه القايمة = «س»
  private static final Set<String> SAFE = new HashSet<>(); static { for (String w : ("date time amount value balance available current running opening closing ledger debit credit dr cr deposit withdrawal transfer fee fees charge charges pos atm purchase payment statement account transaction transactions details description from to today yesterday am pm all in out reference ref no number type currency search filter more load show "
    + "تاريخ التاريخ وقت الوقت مبلغ المبلغ قيمه القيمه رصيد الرصيد متاح المتاح حالي الحالي مدين المدين دائن الدائن ايداع سحب تحويل تحويلات عموله رسوم مصاريف خصم اضافه شراء دفع سداد كشف حساب الحساب حسابات معامله معاملات المعامله المعاملات عمليه العمليه العمليات حركه الحركات وصف الوصف بيان البيان تفاصيل من الي اليوم امس الكل وارد صادر مرجع رقم نوع العمله بحث المزيد عرض ص م "
    + "egp le e l sar sr usd eur gbp aed kwd جنيه مصري ج ر ريال سعودي دولار امريكي يورو").split(" ")) SAFE.add(w); SAFE.addAll(MON.keySet()); SAFE.remove("س"); }
  static String mask(String s) {
    s = norm(s); StringBuilder o = new StringBuilder(), w = new StringBuilder(); for (int i = 0; i <= s.length(); ) { int c = i < s.length() ? s.codePointAt(i) : -1; boolean let = c >= 0 && (Character.isLetter(c) || Character.getType(c) == Character.NON_SPACING_MARK || Character.getType(c) == Character.COMBINING_SPACING_MARK);
      if (let) w.appendCodePoint(c); else { if (w.length() > 0) { o.append(SAFE.contains(fold(w.toString())) ? w : "س"); w.setLength(0); } if (c < 0) break; int k = Character.getType(c); o.append(Character.isDigit(c) || k == Character.LETTER_NUMBER || k == Character.OTHER_NUMBER ? "9" : c < 128 || "،؛؟£€﷼٪".indexOf(c) >= 0 ? new String(Character.toChars(c)) : "·"); } i += Character.charCount(c); }
    return o.toString();
  }
  static String sample(Node n) { StringBuilder o = new StringBuilder(); sample(n, 0, o); return o.toString(); }
  private static void sample(Node n, int d, StringBuilder o) {
    if (o.length() > 60_000) return; String c = n.cls.substring(Math.max(n.cls.lastIndexOf('.'), n.cls.lastIndexOf('$')) + 1).replaceAll("[^A-Za-z]", ""); if (c.length() > 24) c = c.substring(0, 24);
    if (n.text != null || n.scroll || n.kids.size() != 1) { for (int i = Math.min(d, 30); i > 0; i--) o.append('.'); o.append(n.cls.startsWith("android") ? c : "X").append(n.scroll ? "*" : "").append(" [").append(n.l).append(',').append(n.t).append(',').append(n.r).append(',').append(n.b).append(']').append(n.text == null ? "" : " «" + mask(n.text.replaceAll("[\\r\\n]+", " / ")) + "»").append('\n'); }
    for (Node k : n.kids) sample(k, d + 1, o);
  }
}

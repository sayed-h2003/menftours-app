// الكتابة أوفلاين على دوال البرنامج الحقيقية (بنية السحابة من غير بيانات + بيانات وهمية) — tools/offw_pg/run.sh <schema.sql> ⇒ SMM_OFFW_REAL
using System.Text.Json;
using Mirror;
using Npgsql;
using Xunit;
using Xunit.Abstractions;

[Collection("db")]
public class OffwRealTests
{
    static readonly string? Conn = Environment.GetEnvironmentVariable("SMM_OFFW_REAL"); readonly ITestOutputHelper _out; public OffwRealTests(ITestOutputHelper o) { _out = o; }
    static async Task X(string sql) { await using var c = new NpgsqlConnection(Conn); await c.OpenAsync(); await new NpgsqlCommand(sql, c) { CommandTimeout = 120 }.ExecuteNonQueryAsync(); }
    static async Task<string> S(string sql) { await using var c = new NpgsqlConnection(Conn); await c.OpenAsync(); return (await new NpgsqlCommand(sql, c) { CommandTimeout = 120 }.ExecuteScalarAsync())?.ToString() ?? ""; }
    static JsonElement J(string s) => JsonDocument.Parse(s).RootElement;
    /// <summary>بصمة كل جدول في public (غير بصمات الواجهة) — الرجوع لازم يرجّع القاعدة كلها زي ما كانت، مش الجداول اللي في بالنا بس.</summary>
    static async Task<Dictionary<string, string>> Snap()
    {
        await using var c = new NpgsqlConnection(Conn); await c.OpenAsync(); await new NpgsqlCommand("set timezone = 'UTC'; create or replace function pg_temp.h(t text) returns text language plpgsql as $$ declare r text; begin execute format('select md5(coalesce(string_agg(x, ''|'' order by x), '''')) from (select to_jsonb(t)::text x from public.%I t) z', t) into r; return r; end $$", c).ExecuteNonQueryAsync();
        var d = new Dictionary<string, string>(); await using var r = await new NpgsqlCommand("select relname::text, pg_temp.h(relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('data_versions', 'app_secrets')", c).ExecuteReaderAsync(); while (await r.ReadAsync()) d[r.GetString(0)] = r.GetString(1); return d;
    }
    static string Diff(Dictionary<string, string> a, Dictionary<string, string> b) => string.Join(",", a.Keys.Where(k => a[k] != b[k]).OrderBy(x => x, StringComparer.Ordinal));

    [SkippableFact]
    public async Task RealScreensWriteCancelAndComeBack()
    {
        Skip.If(Conn == null, "SMM_OFFW_REAL not set"); var dir = Path.Combine(Path.GetTempPath(), "offwr" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir); var cfg = MirrorConfig.Load(Path.Combine(dir, "mirror.json")); cfg.OfflineWrites = true; var log = new List<string>();
        await X(@"set session_replication_role = replica; insert into app_config (key, value) values ('perm_maps', '{}'), ('p2', '{}') on conflict do nothing;
            insert into gl_settings (key, value) values ('startDate', '01/01/2026'), ('rate_SAR', '13'), ('rate_USD', '50'), ('baseCurrency', 'EGP'), ('fx_bridge', 'لا'), ('seq_REC', '40') on conflict do nothing;
            insert into gl_accounts (acc_type, code, name, is_group, active, category, currency) values ('asset', '1101', 'خزنة تجريبية', false, true, 'safe', 'EGP'), ('asset', '1201', 'عميل تجريبي', false, true, 'client', 'EGP'), ('expense', '5101', 'مصروف تجريبي', false, true, null, 'EGP'), ('expense', '5102', 'موقوف', false, false, null, 'EGP');
            insert into store_meta (tbl) select unnest(array['clients', 'trips', 'acc_payments', 'acc_items', 'acc_meta']) on conflict do nothing; set session_replication_role = origin; grant usage on schema public, extensions, auth to authenticated; grant execute on all functions in schema public to authenticated;");
        foreach (var f in new[] { "98_read_only.sql", "96_offw.sql" }) await X(await File.ReadAllTextAsync(Path.Combine(OffwPureTests.DbDir(), f)));
        var o = new Offw(Conn!, cfg, OffwPolicy.Load(Path.Combine(OffwPureTests.DbDir(), "offw_policy.json")), new OffwJournal(Path.Combine(dir, "j.dat"), "k"), log.Add);
        var me = J("{\"role\":\"authenticated\",\"app_user\":\"tester\",\"sub\":\"tester\",\"perms\":[\"admin\"]}"); var s0 = await Snap(); var rids = new List<string>();
        async Task<JsonElement> Rw(string fn, string args, bool paper = true)
        {
            var r = await o.ExecAsync("rw_call", J($"{{\"p_fn\":\"{fn}\",\"p_args\":{args},\"p_rid\":\"{Guid.NewGuid()}\"}}"), me); _out.WriteLine(fn + " ⇒ " + r.Status + " " + (r.Json.Length > 260 ? r.Json[..260] : r.Json));
            if (paper) { Assert.Equal(200, r.Status); Assert.NotNull(r.Rid); rids.Add(r.Rid!); } else Assert.Null(r.Rid); return J(r.Json);
        }
        async Task<JsonElement> Fn(string fn, string body) { var r = await o.ExecAsync(fn, J(body), me); _out.WriteLine(fn + " ⇒ " + r.Status + " " + (r.Json.Length > 260 ? r.Json[..260] : r.Json)); Assert.Equal(200, r.Status); Assert.NotNull(r.Rid); rids.Add(r.Rid!); return J(r.Json); }
        string L(string a, int d, int c) => $"{{\"account\":\"{a}\",\"debit\":{d},\"credit\":{c}}}";

        var v = (await Rw("glSaveEntry", $"[null,{{\"type\":\"سند قبض\",\"date\":\"05/12/2026\",\"desc\":\"تجربة\",\"lines\":[{L("1101", 900, 0)},{L("1201", 0, 900)}]}},true]")).GetProperty("d"); Assert.Equal("JE-9000001", v.GetProperty("id").GetString()); Assert.Equal("REC-00041", v.GetProperty("voucherNo").GetString());
        var j = (await Rw("glSaveEntry", $"[null,{{\"type\":\"قيد يومية\",\"date\":\"06/12/2026\",\"desc\":\"قيد\",\"lines\":[{L("5101", 70, 0)},{L("1101", 0, 70)}]}},true]")).GetProperty("d"); var jid = j.GetProperty("id").GetString();
        await Rw("glSaveEntry", $"[null,{{\"type\":\"قيد يومية\",\"date\":\"06/12/2026\",\"desc\":\"x\",\"lines\":[{L("5102", 70, 0)},{L("1101", 0, 70)}]}},true]", false);   // حساب موقوف: نفس رسالة السحابة ومن غير ورقة
        await Rw("glSaveEntry", $"[null,{{\"id\":\"{jid}\",\"baseVer\":\"{j.GetProperty("ver").GetString()}\",\"type\":\"قيد يومية\",\"date\":\"06/12/2026\",\"desc\":\"معدّل\",\"lines\":[{L("5101", 80, 0)},{L("1101", 0, 80)}]}},true]");
        await Rw("addClientRecord", "[null,\"عميل وهمي\",\"0100\",\"\"]");
        await Rw("saveTrip", "[null,0,{\"name\":\"رحلة وهمية\",\"departDate\":\"01/01/2027\",\"returnDate\":\"10/01/2027\"}]");
        await Rw("saveAccPayment", "[null,{\"client\":\"عميل وهمي\",\"trip\":\"رحلة وهمية\",\"ptype\":\"تحويل\",\"amount\":100,\"currency\":\"SAR\",\"rate\":13,\"date\":\"07/12/2026\"}]");
        await Fn("cal_save_u", $"{{\"p\":{{\"d\":\"{DateTime.UtcNow:yyyy-MM-dd}\",\"t\":\"تذكير\"}}}}");
        Assert.Equal("820", await S("select sum(debit_base - credit_base)::int from gl_lines where account_code = '1101'"));   // الأرصدة على الجهاز شاملة الأوراق
        var list = await o.ListAsync(); foreach (var x in list) _out.WriteLine($"#{x.Ord} {x.Title} ({x.Rows})"); Assert.Equal(rids.Count, list.Count); _out.WriteLine("جداول اتلمست: " + Diff(s0, await Snap()));

        // إلغاء ورقة قديمة وراها أوراق مش معتمدة عليها ⇒ ينفع · وقيد عليه تعديل بعده ⇒ لأ
        Assert.False((await o.CancelAsync(rids[1], null)).ok);
        // قاعدة نسخة قديمة رجعت (نضيفة من غير أي ورقة) ⇒ إعادة التطبيق من الملف: التعديل لازم يلاقي القيد برقمه الجديد
        File.Copy(Path.Combine(dir, "j.dat"), Path.Combine(dir, "j2.dat")); var before = await S("select count(*) || ':' || sum(debit) from gl_lines");
        foreach (var r in Enumerable.Reverse(rids)) { var (ok, msg) = await o.CancelAsync(r, null); Assert.True(ok, msg); }
        Assert.Equal("", Diff(s0, await Snap())); Assert.NotEqual(before, await S("select count(*) || ':' || sum(debit) from gl_lines"));
        await X("delete from mirror.offw_q; delete from mirror.offw_chg"); var o2 = new Offw(Conn!, cfg, o.Policy, new OffwJournal(Path.Combine(dir, "j2.dat"), "k"), log.Add);
        Assert.Equal(rids.Count, (await o2.ReconcileAsync()).stuck); var re = await o2.ReapplyAsync(); foreach (var x in await o2.ListAsync()) _out.WriteLine($"بعد الاسترجاع #{x.Ord} {x.St} {x.Title} {x.Err}");
        Assert.Equal((rids.Count, 0), re); Assert.Equal(before, await S("select count(*) || ':' || sum(debit) from gl_lines")); Assert.Equal("معدّل", await S("select description from gl_entries where status <> '' order by seq desc limit 1"));
        foreach (var r in Enumerable.Reverse(rids)) Assert.True((await o2.CancelAsync(r, null)).ok); Assert.Equal("", Diff(s0, await Snap()));
        foreach (var l in log) _out.WriteLine(l); Directory.Delete(dir, true);
    }
}

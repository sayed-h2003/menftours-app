// (906) أرشيف الإقرارات والفواتير على قاعدتين حقيقيتين (سحابة + جهاز) — tools/taxwin906_pg/run.sh
using System.Text.Json;
using Mirror;
using Npgsql;
using Xunit;

[Collection("db")]
public class ArchiveTests
{
    static readonly string? Cloud = Environment.GetEnvironmentVariable("SMM_ARC_CLOUD"), Dev = Environment.GetEnvironmentVariable("SMM_ARC_DEV");
    readonly List<string> _log = new();
    static async Task X(string conn, string sql) { await using var c = new NpgsqlConnection(conn); await c.OpenAsync(); await using var q = new NpgsqlCommand(sql, c); await q.ExecuteNonQueryAsync(); }
    static async Task<string> S(string conn, string sql) { await using var c = new NpgsqlConnection(conn); await c.OpenAsync(); await using var q = new NpgsqlCommand(sql, c); return (await q.ExecuteScalarAsync())?.ToString() ?? ""; }
    static async Task<JsonDocument> Rpc(string fn, object args)
    {
        await using var c = new NpgsqlConnection(Cloud); await c.OpenAsync();
        await using (var s = new NpgsqlCommand("set role mirror; select set_config('request.jwt.claims', '{\"role\":\"mirror\",\"app_user\":\"m1\"}', false)", c)) await s.ExecuteNonQueryAsync();
        var ps = JsonSerializer.SerializeToElement(args).EnumerateObject().ToList(); await using var q = new NpgsqlCommand($"select {fn}({string.Join(", ", ps.Select((p, i) => p.Name + " => " + (p.Name switch { "p" => $"${i + 1}::jsonb", "p_k" => $"(select array_agg(x) from jsonb_array_elements_text(${i + 1}::jsonb) x)", "p_b" => $"(select array_agg(x::int) from jsonb_array_elements_text(${i + 1}::jsonb) x)", "p_nb" => $"${i + 1}::int", _ => $"${i + 1}::text" })))})::text", c);
        foreach (var p in ps) q.Parameters.AddWithValue(p.Value.ValueKind == JsonValueKind.String ? p.Value.GetString()! : p.Value.GetRawText());
        return JsonDocument.Parse((string)(await q.ExecuteScalarAsync())!);
    }
    ArchiveService Svc(string dir) => new(MirrorConfig.Load(Path.Combine(dir, "config.json")), Dev!, _log.Add);
    int sent;
    static string Tmp() { var d = Path.Combine(Path.GetTempPath(), "arc906_" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(d); return d; }

    [Fact]
    public void TotalsSortLikePostgresC() => Assert.Equal(ArchiveService.Total(new[] { ("ب", "2"), ("a", "1"), ("Z", "0") }), ArchiveService.Md5("012"u8.ToArray()));

    [SkippableFact]
    public async Task OlderPeriodsLiveOnTheDeviceAndAreConfirmed()
    {
        Skip.If(Cloud == null || Dev == null, "SMM_ARC_CLOUD not set");
        var dir = Tmp(); var a = Svc(dir); var W = int.Parse(await S(Cloud!, "select extract(year from _tax_win_from())::int")); await X(Cloud!, "delete from tax_arc_dev");
        try
        {
            // الطريق الحقيقي للجهاز: LiveSync + mirror_live الحيّة (مش نسخ من السحابة) ⇒ PDF الإقرارات والمرفوعات والمرتبات بمحتواها
            await X(Cloud!, "insert into bak.log (day, tbl, n) values (current_date, '*', 1), (current_date, 'einv_documents', 1)"); await X(Dev!, "insert into mirror.state (k, v) values ('sync_cursor', jsonb_build_object('day', current_date::text)) on conflict (k) do nothing");
            var ls = new LiveSync(Dev!, Array.Empty<string>(), _log.Add); async Task<JsonDocument> Count(string fn, object x) { if (fn == "mirror_live_rows") sent++; return await Rpc(fn, x); }
            Assert.Equal("ok", (await ls.RunAsync(Count, only: LiveSync.Extra)).St);
            foreach (var t in new[] { "tax_file", "pay_decl_arc", "vat_filed", "vat_filed_part" }) { var sql = $"select count(*) || ':' || coalesce(md5(string_agg(md5((to_jsonb(t) - 'seen_at')::text), ',' order by (to_jsonb(t) - 'seen_at')::text collate \"C\")), '') from {t} t"; Assert.Equal(await S(Cloud!, sql), await S(Dev!, sql)); }
            Assert.Equal("2900101" + "1234567", await S(Dev!, "select min(arc #>> '{r,0,0}') from pay_decl_arc where arc::text like '%290010%'")); Assert.Equal("01020304", await S(Dev!, "select encode(b, 'hex') from tax_file limit 1"));
            sent = 0; await ls.RunAsync(Count, only: LiveSync.Extra); Assert.Equal(0, sent);   // من غير تغيير ⇒ ولا صف كبير بينزل تاني
            var before = await S(Dev!, "select md5(string_agg(v::text, '|' order by form_no)) from vat_filed v");
            var s = await a.RunAsync(Rpc); Assert.NotNull(s); var want = await S(Cloud!, "select string_agg(kind || y || ':' || n, ',' order by kind, y) from _tax_arc_man()"); Assert.Equal(want, string.Join(",", s!.Periods.OrderBy(p => p.Kind, StringComparer.Ordinal).ThenBy(p => p.Y).Select(p => $"{p.Kind}{p.Y}:{p.N}"))); Assert.All(s.Periods, p => Assert.True(p.Ok && p.FileOk && (p.Y < W || p.Kind is "file" or "pay"), p.ToString()));   // كل اللي السحابة مستنياه موجود ومؤكد
            Assert.Contains(s.Periods, p => p.Kind == "file"); Assert.Contains(s.Periods, p => p.Kind == "pay" && p.Y == W); Assert.Equal("1", await S(Dev!, "select count(*) from mirror.arc_row r join mirror.arc_blob b on b.h = r.bh where r.kind = 'pay' and convert_from(b.b, 'UTF8') like '%2900101' || '1234567%'"));   // المرتبات بمحتواها في الأرشيف، والسنين الحالية كمان
            Assert.Contains(s.Periods, p => p.Kind == "vat" && p.Bytes > 100000);
            Assert.Equal(before, await S(Dev!, "select md5(string_agg(v::text, '|' order by form_no)) from vat_filed v"));   // الجداول الأصلية ما اتلمستش
            Assert.Equal(s.Periods.Count.ToString(), await S(Cloud!, "select count(*) from tax_arc_dev where ok and file_ok")); Assert.Equal(s.Periods.Count, ArchiveService.Last(MirrorConfig.Load(Path.Combine(dir, "config.json")))!.Periods.Count);
            Assert.DoesNotContain(_log, l => l.Contains("968800001") || l.Contains("2900101" + "1234567") || l.Contains("إيصال.pdf"));   // السجل من غير أرقام تسجيل

            // إضافة بس — حتى في وضع المزامنة (replica)
            foreach (var sql in new[] { "delete from mirror.arc_row", "truncate mirror.arc_blob cascade", "set session_replication_role = replica; update mirror.arc_row set r = 'x'", "set session_replication_role = replica; delete from mirror.arc_blob" }) await Assert.ThrowsAsync<PostgresException>(() => X(Dev!, sql));

            // نفس الجهاز، نسختين ⇒ رقمين وبصمة جهاز واحدة
            var d2 = Tmp(); var (x1, m1) = a.Device(); var (x2, m2) = Svc(d2).Device(); Assert.Equal((x1, m1), a.Device()); Assert.NotEqual(x1, x2); Assert.Equal(m1, m2);
            var mid = ArchiveService.MachineId; try { ArchiveService.MachineId = () => "another-guid-1"; Assert.NotEqual(m1, Svc(d2).Device().Mach); ArchiveService.MachineId = () => ""; var no = await Svc(d2).RunAsync(Rpc); Assert.All(no!.Periods, p => Assert.False(p.Ok)); Assert.Contains("رقم الجهاز", no.Err); } finally { ArchiveService.MachineId = mid; }   // من غير رقم من النظام ⇒ مفيش تأكيد (مش اسم الجهاز)
            Directory.Delete(d2, true);

            // محتوى/صف تلف في القاعدة ⇒ بيتصلّح (من الجدول الأصلي، ولو مش موجود من الملف)
            async Task Hurt(string sql) { await X(Dev!, "alter table mirror.arc_blob disable trigger all; alter table mirror.arc_row disable trigger all; " + sql + "; alter table mirror.arc_blob enable always trigger arc_guard; alter table mirror.arc_blob enable always trigger arc_guard_u; alter table mirror.arc_row enable always trigger arc_guard; alter table mirror.arc_row enable always trigger arc_guard_u"); }
            await Hurt("update mirror.arc_blob set b = '\\x00' where h in (select bh from mirror.arc_row where kind = 'vat' order by k limit 2)"); s = await a.RunAsync(Rpc); Assert.All(s!.Periods, p => Assert.True(p.Ok, p.ToString())); Assert.Contains(_log, l => l.Contains("اتصلّح 2"));
            await Hurt("update mirror.arc_row set r = 'x' where kind = 'vat' and k = (select min(k) from mirror.arc_row where kind = 'vat')"); s = await a.RunAsync(Rpc); Assert.All(s!.Periods, p => Assert.True(p.Ok, p.ToString())); Assert.Equal("0", await S(Dev!, "select count(*) from mirror.arc_row where md5(r || '|' || bh) <> h"));
            await Assert.ThrowsAsync<PostgresException>(() => X(Dev!, "update mirror.arc_blob set b = '\\x01'"));   // الإصلاح مش باب للتعديل

            // فترة كاملة ما وصلتش للجهاز ⇒ ناقص وباين، مش «كله مؤكد»
            await X(Dev!, $"create table t_keep as select * from vat_filed where left(ym, 4)::int = {W - 2}; delete from vat_filed where left(ym, 4)::int = {W - 2}"); s = await a.RunAsync(Rpc);
            var miss = s!.Periods.Single(p => p.Kind == "vat" && p.Y == W - 2); Assert.True(miss.Missing == 12 && !miss.Ok, miss.ToString()); Assert.Equal("False", await S(Cloud!, $"select ok from tax_arc_dev where dev = '{a.Device().Dev}' and kind = 'vat' and y = {W - 2}"));
            await X(Dev!, "insert into vat_filed select * from t_keep; drop table t_keep"); s = await a.RunAsync(Rpc); Assert.All(s!.Periods, p => Assert.True(p.Ok, p.ToString()));

            // ملف الأرشيف اتلف/اتقص ⇒ بيتكتب تاني سليم
            var f = Directory.GetFiles(a.Dir, "arc_vat_*.gz").OrderBy(x => x).First(); var len = new FileInfo(f).Length; var by = await File.ReadAllBytesAsync(f); await File.WriteAllBytesAsync(f, by[..(by.Length / 2)]);
            s = await a.RunAsync(Rpc); Assert.All(s!.Periods, p => Assert.True(p.Ok, p.ToString())); Assert.Equal(len, new FileInfo(f).Length);
            var at = File.GetLastWriteTimeUtc(f); await a.RunAsync(Rpc); Assert.Equal(at, File.GetLastWriteTimeUtc(f));   // من غير تغيير ⇒ ما بيتكتبش

            // السحابة شالت الـPDF (906b) والجهاز زامن ⇒ البصمة زي ما هي، والفترة القديمة بتفتح من الأرشيف
            const string rm = "insert into tax_arc_out (kind, k, y, h, n_b) select 'vat', rin || '/' || form_no, left(ym, 4)::int, md5, len from vat_filed where pdf is not null and left(ym, 4)::int < extract(year from _tax_win_from()); update vat_filed set pdf = null, cut = null, len = null, md5 = null where left(ym, 4)::int < extract(year from _tax_win_from())";
            var key = await S(Cloud!, $"select rin || '|' || form_no || '|' || md5 from vat_filed where pdf is not null and left(ym, 4)::int = {W - 1} order by 1 limit 1"); var kp = key.Split('|');
            await X(Cloud!, rm); await X(Dev!, rm); s = await a.RunAsync(Rpc); Assert.All(s!.Periods, p => Assert.True(p.Ok && p.Missing == 0, p.ToString()));
            string Open() => $"select md5(decode(vat_filed_get('{kp[0]}', '{kp[1]}') ->> 'b64', 'base64')) from (select set_config('request.jwt.claims', '{{\"app_user\":\"a\",\"perms\":[\"admin\"]}}', false)) z";
            Assert.Equal(kp[2], await S(Dev!, Open())); Assert.Equal("", await S(Cloud!, Open()));

            // النسخة اليومية من غير محتوى الأرشيف ⇒ استرجاع وتبديل ⇒ المحتوى بيرجع من archive\ والملف القديم بيفتح
            var port = Environment.GetEnvironmentVariable("SMM_ARC_PORT")!; Directory.CreateDirectory(Path.Combine(dir, "db"));
            await File.WriteAllTextAsync(Path.Combine(dir, "db", "01_bootstrap.sql"), "create schema mirror; create schema if not exists extensions;"); foreach (var f0 in new[] { "97_lockdown.sql" }) await File.WriteAllTextAsync(Path.Combine(dir, "db", f0), "select 1;");
            await File.WriteAllTextAsync(Path.Combine(dir, "config.json"), JsonSerializer.Serialize(new { pgPort = int.Parse(port), dbName = "arc_dev", pgBinDir = Environment.GetEnvironmentVariable("SMM_ARC_PGBIN") }));
            var bcfg = MirrorConfig.Load(Path.Combine(dir, "config.json")); var bs = new BackupService(bcfg, new LocalSecrets { MirrorPw = "x" }, _log.Add); var rows0 = await S(Dev!, "select (select count(*) from mirror.arc_row) || '|' || (select count(*) from mirror.arc_blob)"); Assert.NotEqual("0|0", rows0);
            Assert.True(await new ArchiveService(bcfg, Dev!, _log.Add).FilesCoverAsync()); const string CN = "select (select count(*) from mirror.arc_row) || '|' || (select count(*) from mirror.arc_blob)"; var sideDb = Dev!.Replace("arc_dev", BackupService.RestoreDb); var D0 = new DateOnly(2030, 5, 6);
            // أول نسخة كاملة (بالأرشيف) · الأيام اللي بعدها من غيره · بعد أسبوع كاملة · وأول الشهر
            foreach (var (dd, fullB) in new[] { (0, true), (1, false), (6, false), (7, true), (8, false), (26, true) }) { var (k1, m1b) = await bs.RunAsync(D0.AddDays(dd), force: true); Assert.True(k1, m1b); var r1 = await bs.RestoreAsync(Path.Combine(bcfg.BackupDirR, BackupService.FileName(D0.AddDays(dd)))); Assert.True(r1.Ok, r1.Msg); NpgsqlConnection.ClearAllPools(); Assert.True(await S(sideDb, CN) == (fullB ? rows0 : "0|0"), "day " + dd); }
            var (bok, bmsg) = await bs.RunAsync(D0.AddDays(27), force: true); Assert.True(bok, bmsg);
            var ri = await bs.RestoreAsync(bs.LastFile()!); Assert.True(ri.Ok, ri.Msg); NpgsqlConnection.ClearAllPools(); NpgsqlConnection.ClearAllPools(); var side = Dev!.Replace("arc_dev", BackupService.RestoreDb); Assert.Equal("0|0", await S(side, "select (select count(*) from mirror.arc_row) || '|' || (select count(*) from mirror.arc_blob)"));   // الاستبعاد شغال فعلاً
            NpgsqlConnection.ClearAllPools(); var (sok, smsg) = await bs.SwapAsync(); Assert.True(sok, smsg); NpgsqlConnection.ClearAllPools(); Assert.Equal(rows0, await S(Dev!, "select (select count(*) from mirror.arc_row) || '|' || (select count(*) from mirror.arc_blob)")); Assert.Equal(kp[2], await S(Dev!, Open())); Assert.Equal("", smsg);   // كله رجع ⇒ من غير تنبيه
            // جهاز جديد: النسخة اتنقلت من غير فولدر archive ⇒ رسالة واضحة + سطر في backup.log
            ri = await bs.RestoreAsync(bs.LastFile()!); Assert.True(ri.Ok, ri.Msg); NpgsqlConnection.ClearAllPools(); Directory.Move(a.Dir, a.Dir + "_x"); (sok, smsg) = await bs.SwapAsync(); Assert.True(sok, smsg); Assert.Contains("الأرشيف المحلي ناقص بعد الاسترجاع", smsg); Assert.Contains("vat " + (W - 1), smsg); Assert.Contains("الأرشيف المحلي ناقص", await File.ReadAllTextAsync(Path.Combine(bcfg.BackupDirR, "backup.log")));
            Directory.Move(a.Dir + "_x", a.Dir); NpgsqlConnection.ClearAllPools(); s = await a.RunAsync(Rpc); Assert.Equal(rows0, await S(Dev!, CN));   // رجّعنا الفولدر ⇒ رجع
            // نسخة مشفّرة: ملفات الأرشيف بتتشفّر معاها وبتتفك بنفس كلمة السر
            var (eok, emsg) = await new OpsBackup(bcfg, _log.Add).RunAsync("pw-test-123", D0); Assert.True(eok, emsg); foreach (var g in Directory.GetFiles(a.Dir, "arc_*.jsonl.gz")) Assert.Equal(await File.ReadAllBytesAsync(g), OpsBackup.Decrypt(Path.Combine(dir, "data", "opsbak", Path.GetFileName(g).Replace(".jsonl.gz", ".smpb")), "pw-test-123"));
            var (e2, em2) = await new OpsBackup(bcfg, _log.Add).RunAsync("pw-test-456", D0); Assert.True(e2, em2); foreach (var g in Directory.GetFiles(a.Dir, "arc_*.jsonl.gz")) Assert.Equal(await File.ReadAllBytesAsync(g), OpsBackup.Decrypt(Path.Combine(dir, "data", "opsbak", Path.GetFileName(g).Replace(".jsonl.gz", ".smpb")), "pw-test-456"));   // كلمة سر جديدة ⇒ بتتشفّر بيها
            // ملف الأرشيف ناقص ⇒ النسخة بتشيل المحتوى معاها
            var hid = Directory.GetFiles(a.Dir, "arc_vat_*.gz").First(); File.Move(hid, hid + ".x"); (bok, bmsg) = await bs.RunAsync(D0.AddDays(28), force: true); Assert.True(bok, bmsg); ri = await bs.RestoreAsync(bs.LastFile()!); NpgsqlConnection.ClearAllPools(); Assert.Equal(rows0, await S(side, "select (select count(*) from mirror.arc_row) || '|' || (select count(*) from mirror.arc_blob)")); File.Move(hid + ".x", hid);

            // القاعدة المحلية رجعت لنسخة من غير أرشيف ⇒ الملفات بترجّعه
            await X(Dev!, "drop table mirror.arc_row, mirror.arc_blob"); s = await a.RunAsync(Rpc); Assert.All(s!.Periods, p => Assert.True(p.Ok, p.ToString())); Assert.Contains(_log, l => l.Contains("رجع ")); Assert.Equal(kp[2], await S(Dev!, Open()));

            // السحابة مسحت صفوف خالص ⇒ الأرشيف زي ما هو
            var n0 = await S(Dev!, "select count(*) from mirror.arc_row"); foreach (var c in new[] { Cloud!, Dev! }) await X(c, $"delete from einv_documents where issued_at < '{W}-01-01'");
            s = await a.RunAsync(Rpc); Assert.Equal(n0, await S(Dev!, "select count(*) from mirror.arc_row")); Assert.DoesNotContain(s!.Periods, p => p.Kind == "einv");

            // صف اتغيّر في السحابة ولسه ما وصلش ⇒ الفترة دي بس مش مؤكدة
            await X(Cloud!, $"update vat_filed set st = 'NEW' where rin = '{kp[0]}' and form_no = '{kp[1]}'"); s = await a.RunAsync(Rpc);
            Assert.False(s!.Periods.Single(p => p.Kind == "vat" && p.Y == W - 1).Ok); Assert.True(s.Periods.Single(p => p.Kind == "vat" && p.Y == W - 2).Ok); await X(Cloud!, $"update vat_filed set st = 'F' where rin = '{kp[0]}' and form_no = '{kp[1]}'");

            // جهاز جديد بعد الشيل ومن غير أرشيف ⇒ ناقص ومش مؤكد (ما بيدّعيش)
            await X(Dev!, "drop table mirror.arc_row, mirror.arc_blob"); var d3 = Tmp(); s = await Svc(d3).RunAsync(Rpc); Assert.Contains(s!.Periods, p => p.Kind == "vat" && p.Missing > 0 && !p.Ok && p.Note.Length > 0); Directory.Delete(d3, true);

            // السحابة من غير 906 · المفتاح موقوف
            s = await a.RunAsync((_, _) => throw new CloudApiException(404, "PGRST202", "no fn")); Assert.Contains("906", s!.Err); Assert.All(s.Periods, p => Assert.False(p.Ok));
            await X(Dev!, "update app_config set value = value || '{\"tax_arc\":false}' where key = 'p2'"); Assert.True((await a.RunAsync(Rpc))!.Off);
        }
        finally { Directory.Delete(dir, true); }
    }
}

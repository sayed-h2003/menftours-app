// Smart Manager Local Mirror — رفع الأوراق المسجّلة أوفلاين للسحابة (ملف 804: offw_push / offw_stat / offw_info). docs/OFFLINE_WRITES_DESIGN.md قسم 5
//   · الدخول بحساب صاحب الورقة نفسه على السحابة (app_login) والرمز في الذاكرة بس ⇒ القيد بيتسجل باسمه وبصلاحيته. مدير/مالك بس.
//   · ورقة ورقة بالترتيب، وأول مشكلة بتوقف اللي بعدها. قبل كل إرسال: علامة «sending» في القاعدة والملف ⇒ النت قطع في النص = الورقة ما تتلغيش لحد ما نتأكد.
//   · التكرار مستحيل من ناحيتين: offw_stat قبل أي إعادة، وoffw_done على السحابة بنفس رقم الورقة.
//   · بعد آخر ورقة: كل صفوف الجهاز بترجع لحالة السحابة، وبعدها الصفوف النهائية اللي السحابة رجّعتها بتتكتب ⇒ من غير ما نستنى مزامنة الليل.
using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;

namespace Mirror;

public sealed partial class Offw
{
    public sealed record UpState(bool Running, int Done, int Total, long Ord, string St, string Msg);   // St: idle | run | ok | login | off | net | conflict | failed | review | wait
    volatile UpState _us = new(false, 0, 0, 0, "idle", ""); public UpState Up => _us; void ClearUp() { if (!_us.Running) _us = new(false, 0, 0, 0, "idle", ""); }   // المشكلة اتحلّت ⇒ التلقائي يقدر يكمّل
    readonly Dictionary<string, string> _tok = new(StringComparer.Ordinal); readonly SemaphoreSlim _upOne = new(1, 1);
    /// <summary>أسعار الصرف على السحابة وقت آخر سؤال (تنبيه بس).</summary>
    public Dictionary<string, decimal> Rates { get; } = new(StringComparer.Ordinal);
    public string[] LoggedIn { get { lock (_tok) return _tok.Where(t => MirrorAuth.Fresh(t.Value, 60)).Select(t => t.Key).ToArray(); } }
    public void Logout() { lock (_tok) _tok.Clear(); }
    string? Token(string usr) { lock (_tok) return _tok.TryGetValue(usr, out var t) && MirrorAuth.Fresh(t, 60) ? t : null; }

    const string NoService = "خدمة الرفع غير متاحة على الخادم بعد. تبقى الأوراق محفوظة على الجهاز.";
    static bool Missing(CloudApiException e) => e.Status == 404 || e.Code is "PGRST202" or "42883";
    static bool Dropped(Exception e) => e is HttpRequestException or TaskCanceledException or IOException || (e is CloudApiException c && (c.Status >= 502 || c.Status == 0));

    /// <summary>دخول السحابة لحساب صاحب الأوراق. كلمة السر ما بتتخزنش ولا بصمتها.</summary>
    public async Task<(bool ok, string msg)> LoginAsync(CloudApi api, string user, string password, CancellationToken ct = default)
    {
        user = user.Trim(); if (user.Length == 0 || password.Length == 0) return (false, "اكتب اسم المستخدم وكلمة المرور.");
        try
        {
            using var d = await api.RpcAsync("app_login", new { p_user = user, p_hash = LocalSecrets.Sha256Hex(password) }, null, ct); var r = d.RootElement;
            if (r.ValueKind != JsonValueKind.Object || !(r.TryGetProperty("success", out var ok) && ok.ValueKind == JsonValueKind.True) || !r.TryGetProperty("token", out var t) || t.GetString() is not { Length: > 0 } tok)
                return (false, r.ValueKind == JsonValueKind.Object && r.TryGetProperty("error", out var e) && e.GetString() is { Length: > 0 } m ? m : "تعذّر الدخول. تأكد من اسم المستخدم وكلمة المرور.");
            using var cl = JsonDocument.Parse(Convert.FromBase64String(Pad(tok.Split('.')[1]))); var c = cl.RootElement;
            if (!(c.TryGetProperty("perms", out var p) && p.ValueKind == JsonValueKind.Array && p.EnumerateArray().Any(x => x.ToString() is "admin" or "all"))) return (false, "رفع الأوراق متاح للمالك والمدير فقط.");
            var who = c.TryGetProperty("app_user", out var u) ? u.GetString() ?? user : user; lock (_tok) _tok[who] = tok;
            using var info = await api.RpcAsync("offw_info", new { }, tok, ct); var on = info.RootElement.TryGetProperty("on", out var o) && o.ValueKind == JsonValueKind.True;
            if (info.RootElement.TryGetProperty("rates", out var rs) && rs.ValueKind == JsonValueKind.Object) foreach (var x in rs.EnumerateObject()) if (decimal.TryParse(x.Value.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var v)) Rates[x.Name] = v;
            return on ? (true, "") : (false, "الرفع موقوف من إعدادات الخادم. تبقى الأوراق محفوظة على الجهاز.");
        }
        catch (CloudApiException e) when (Missing(e)) { return (false, NoService); }
        catch (Exception e) when (Dropped(e)) { return (false, "لا يوجد اتصال بالخادم. حاول مرة أخرى بعد عودة الإنترنت."); }
        catch (CloudApiException e) { return (false, e.Message); }
    }
    static string Pad(string s) { s = s.Replace('-', '+').Replace('_', '/'); return s.PadRight(s.Length + (4 - s.Length % 4) % 4, '='); }

    sealed record Paper(string Rid, long Ord, string St, string Fn, JsonNode Args, string Usr, string At, string Title, JsonArray Base, JsonArray Made, JsonNode? Res, JsonNode? Cloud, JsonNode? Up);
    async Task<List<Paper>> PapersAsync(string where, CancellationToken ct)
    {
        var l = new List<Paper>(); await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        await using (var e = new NpgsqlCommand("select to_regclass('mirror.offw_q') is not null", c)) if (await e.ExecuteScalarAsync(ct) is not true) return l;
        await using var q = new NpgsqlCommand("select jsonb_build_object('rid', rid, 'ord', ord, 'st', st, 'fn', fn, 'args', args, 'usr', usr, 'at', at, 'title', title, 'base', base, 'made', made, 'res', res, 'cloud', cloud, 'up', up)::text from mirror.offw_q where " + where + " order by ord", c);
        await using var r = await q.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct)) { var o = JsonNode.Parse(r.GetString(0))!.AsObject(); l.Add(new((string)o["rid"]!, o["ord"]!.GetValue<long>(), (string)o["st"]!, (string)o["fn"]!, o["args"]!, (string)o["usr"]!, o["at"]!.ToString(), (string?)o["title"] ?? "", o["base"]!.AsArray(), o["made"]!.AsArray(), o["res"], o["cloud"], o["up"])); }
        return l;
    }
    static async Task<Dictionary<string, string[]>> PksAsync(NpgsqlConnection c, CancellationToken ct)
    {
        var pk = new Dictionary<string, string[]>(StringComparer.Ordinal);
        await using var q = new NpgsqlCommand("select c.relname::text, array_agg(a.attname::text) from pg_index i join pg_class c on c.oid = i.indrelid join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indisprimary and c.relnamespace = 'public'::regnamespace group by 1", c);
        await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) pk[r.GetString(0)] = (string[])r[1]; return pk;
    }
    static void PairCloud(IdMap map, Paper p, Dictionary<string, string[]> pk)
    {
        using var was = JsonDocument.Parse(p.Made.ToJsonString()); 
        // السحابة بترجّع كل صف الأمر كتبه في الجدول، والجهاز سجّل الجديد بس ⇒ صف كان موجود واتعدّل ما يدخلش في المقارنة (العدد كان بيختلف والأرقام تطلع «محتاجة مراجعة»)
        var born = p.Made.Select(x => x!["t"] + "\0" + x["k"]).ToHashSet(StringComparer.Ordinal); var old = p.Base.Where(b => b![2] != null).Select(b => (t: (string)b![0]!, k: (string)b[1]!)).Where(b => !born.Contains(b.t + "\0" + b.k)).Select(b => b.t + "\0" + map.Key(b.k)).ToHashSet(StringComparer.Ordinal);
        using var now = JsonDocument.Parse(new JsonArray((p.Cloud!["made"] as JsonArray ?? new()).Where(x => !old.Contains(x!["t"] + "\0" + x["k"])).Select(x => x!.DeepClone()).ToArray()).ToJsonString()); map.Pair(Rows(was.RootElement), Rows(now.RootElement), t => pk.TryGetValue(t, out var k) ? k : Array.Empty<string>());
        using var r0 = JsonDocument.Parse(p.Res?.ToJsonString() ?? "null"); using var r1 = JsonDocument.Parse(p.Cloud["res"]?.ToJsonString() ?? "null"); map.PairRes(r0.RootElement, r1.RootElement);
    }
    /// <summary>خريطة المؤقت ⇐ النهائي من كل ورقة اترفعت (المفتوحة دلوقتي + آخر 30 يوم).</summary>
    async Task<IdMap> SentMapAsync(Dictionary<string, string[]> pk, CancellationToken ct)
    { var m = new IdMap(); foreach (var p in await PapersAsync("cloud is not null and (ended_at is null or ended_at > now() - interval '30 days')", ct)) PairCloud(m, p, pk); return m; }

    async Task SetUpAsync(string rid, object? up, string? err)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var q = new NpgsqlCommand("update mirror.offw_q set up = $2::jsonb, err = $3 where rid = $1::uuid and cloud is null", c); q.Parameters.AddWithValue(rid);
        q.Parameters.Add(new NpgsqlParameter { Value = up == null ? DBNull.Value : JsonSerializer.Serialize(up), NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text }); q.Parameters.Add(new NpgsqlParameter { Value = (object?)err ?? DBNull.Value, NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Text }); await q.ExecuteNonQueryAsync();
    }
    async Task<Paper> SentAsync(Paper p, JsonElement r)
    {
        static JsonNode? N(JsonElement r, string k) => r.TryGetProperty(k, out var v) && v.ValueKind is not JsonValueKind.Null ? JsonNode.Parse(v.GetRawText()) : null;
        var cloud = new JsonObject { ["res"] = N(r, "res"), ["made"] = N(r, "made") ?? new JsonArray(), ["upd"] = N(r, "upd") ?? new JsonArray(), ["extra"] = N(r, "extra") ?? new JsonArray(), ["at"] = DateTimeOffset.UtcNow.ToString("o") };
        _jr.Append(new { e = "sent", rid = p.Rid, cloud });   // الملف الأول: لو الجهاز فصل هنا المطابقة عند التشغيل بتكمّلها
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(); await using var q = new NpgsqlCommand("update mirror.offw_q set cloud = $2::jsonb, up = null, err = null where rid = $1::uuid", c); q.Parameters.AddWithValue(p.Rid); q.Parameters.AddWithValue(cloud.ToJsonString()); await q.ExecuteNonQueryAsync();
        _log($"أوفلاين: اترفعت ورقة #{p.Ord}"); return p with { Cloud = cloud, Up = null };
    }
    async Task<JsonObject> DelsAsync(string rid, CancellationToken ct)
    {
        var o = new JsonObject(); await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var q = new NpgsqlCommand("select t, count(*) from mirror.offw_chg where rid = $1::uuid and op = 'D' group by 1", c); q.Parameters.AddWithValue(rid);
        await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) o[r.GetString(0)] = r.GetInt64(1); return o;
    }

    /// <summary>رفع كل المستني بالترتيب. نداء تاني وهو شغال ⇒ بيرجع الحالة الجارية.</summary>
    public async Task<UpState> UploadAsync(Func<CloudApi> api, CancellationToken ct = default)
    {
        if (!await _upOne.WaitAsync(0, ct)) return _us;
        try { _us = new(true, 0, 0, 0, "run", ""); return _us = await UploadCoreAsync(api, ct) with { Running = false }; }
        catch (Exception e) { _log("رفع الأوراق: " + e.Message); return _us = _us with { Running = false, St = "failed", Msg = "توقّف الرفع بسبب خطأ على الجهاز: " + e.Message }; }
        finally { _upOne.Release(); }
    }
    async Task<UpState> UploadCoreAsync(Func<CloudApi> mk, CancellationToken ct)
    {
        using var api = mk(); int done = 0, total = 0; bool extra = false; UpState End(string st, string msg, long ord = 0) => new(true, done, total, ord, st, msg);
        // (0.4.2) طلب المالك 28/12: الأوراق ما تعتمدش على بعض — ورقة وقفت (تعارض/فشل/مراجعة) ما توقفش اللي بعدها.
        // اللي بيستنى بس: ورقة بتلمس سجلاً كتبته ورقة متوقفة (أو فيها رقم مؤقت لسه مالوش نهائي وفيه أوراق متوقفة) ⇒ «wait» لحد ما تتحل.
        var stopped = new Dictionary<string, (long ord, string st)>(StringComparer.Ordinal); var stopMade = new Dictionary<string, long>(StringComparer.Ordinal); int nConf = 0, nFail = 0, nRev = 0, nWait = 0; long firstOrd = 0; string why1 = "";
        async Task Stop(Paper p, string st, object up, string msg)
        {
            await SetUpAsync(p.Rid, up, msg); stopped[p.Rid] = (p.Ord, st); if (firstOrd == 0) { firstOrd = p.Ord; why1 = msg; }
            foreach (var m in p.Made) stopMade.TryAdd(m!["t"] + "\0" + m["k"], p.Ord);
            if (st == "conflict") nConf++; else if (st == "failed") nFail++; else if (st == "review") nRev++; else nWait++;
        }
        UpState Summary()
        {
            var parts = new List<string>(); if (done > 0) parts.Add($"رُفعت {done} ورقة بنجاح"); if (nConf > 0) parts.Add($"{nConf} متعارضة (لم يُسجَّل منها شيء)"); if (nFail > 0) parts.Add($"{nFail} لم تُرفع"); if (nRev > 0) parts.Add($"{nRev} تحتاج إلى مراجعة"); if (nWait > 0) parts.Add($"{nWait} تنتظر ورقة سابقة");
            var msg = (parts.Count > 0 ? string.Join(" · ", parts) + "." : "اكتمل الرفع.") + (extra ? " عُدّلت معها على الخادم سجلات أخرى، راجع التنبيه على الأوراق أدناه." : "") + (stopped.Count > 0 ? $" الورقة رقم {firstOrd}: {why1.TrimEnd('.')}. الأوراق المتوقفة لا تعطّل غيرها — راجعها ثم «إعادة المحاولة» أو «إلغاء الورقة»." : "");
            return End(nConf > 0 ? "conflict" : nFail > 0 ? "failed" : nRev > 0 ? "review" : nWait > 0 ? "wait" : "ok", msg, firstOrd);
        }
        for (int round = 0; round < 20; round++)   // ورقة اتسجّلت وإحنا بنرفع ⇒ لفة كمان
        {
            var all = await PapersAsync("st in ('pending', 'stuck')", ct); if (all.Count == 0) return End("ok", "لا توجد أوراق في انتظار الرفع.");
            if (all.FirstOrDefault(p => p.St == "stuck") is { } sk) return End("wait", "توجد أوراق تنتظر المزامنة لإعادة تطبيقها على الجهاز. نفّذ المزامنة أولاً ثم أعد الرفع.", sk.Ord);
            var left = all.Where(p => p.Cloud == null).ToList(); total = Math.Max(total, done + left.Count);
            // فيه ورقة متوقفة ⇒ ما نقفلش: FinishAsync بيرجّع صفوف كل الأوراق المعلّقة لأول صورة، فكان هيمسح محتوى المتوقفة. اللي اترفع بيفضل «رُفعت، في انتظار باقي الأوراق» لحد ما تتحل أو تتلغي
            if (left.Count > 0 && left.All(p => stopped.ContainsKey(p.Rid))) return Summary();
            if (left.Count == 0) { if (await FinishAsync(ct)) return Summary(); continue; }
            Dictionary<string, string[]> pk; await using (var c = new NpgsqlConnection(_conn)) { await c.OpenAsync(ct); pk = await PksAsync(c, ct); }
            // اللي اتبعت قبل كده والرد ضاع
            foreach (var g in left.GroupBy(p => p.Usr))
            {
                if (Token(g.Key) is not { } tk) continue;
                foreach (var part in g.Chunk(200))
                    try
                    {
                        using var st = await api.RpcAsync("offw_stat", new { p_rids = part.Select(p => p.Rid).ToArray() }, tk, ct);
                        foreach (var r in st.RootElement.EnumerateArray()) { var i = left.FindIndex(p => p.Rid == r.GetProperty("rid").GetString()); if (i >= 0) { left[i] = await SentAsync(left[i], r); done++; } }
                    }
                    catch (CloudApiException e) when (Missing(e)) { return End("off", NoService); }
                    catch (CloudApiException e) when (e.Status is 401 or 403) { lock (_tok) _tok.Remove(g.Key); }
                    catch (Exception e) when (Dropped(e)) { return End("net", "انقطع الاتصال بالخادم. لم يضع شيء؛ أعد الرفع عند عودة الإنترنت."); }
            }
            var map = await SentMapAsync(pk, ct);
            foreach (var p0 in left)
            {
                if (p0.Cloud != null || stopped.ContainsKey(p0.Rid)) continue; var p = p0; _us = new(true, done, total, p.Ord, "run", "");
                if (Token(p.Usr) is not { } tok) return End("login", $"الورقة رقم {p.Ord} مسجّلة باسم «{p.Usr}». سجّل الدخول بحسابه لمتابعة الرفع.", p.Ord);
                var pick = p.Up?["pick"] is JsonObject pj ? pj.ToDictionary(x => x.Key, x => x.Value!.GetValue<bool>()) : null;
                if (p.Base.Select(b => b![0] + "\0" + b[1]).FirstOrDefault(k => stopMade.ContainsKey(k)) is { } dep)
                { await Stop(p, "wait", new { st = "wait", on = stopMade[dep], pick }, $"تنتظر الورقة رقم {stopMade[dep]}: تعتمد على سجل كتبته تلك الورقة ولم يُرفع بعد. تُرفع تلقائياً بعد حلها."); continue; }
                var (args, unsure) = map.Apply(p.Args, pick);
                if (unsure.Count > 0)
                {
                    if (stopMade.Count > 0) { var on = stopped.Values.Where(x => x.st != "wait").Select(x => x.ord).DefaultIfEmpty(firstOrd).Min(); await Stop(p, "wait", new { st = "wait", on, pick }, $"فيها رقم مؤقت لم يأخذ رقمه النهائي بعد — على الأرجح من الورقة رقم {on} المتوقفة. تُرفع تلقائياً بعد حلها."); continue; }
                    var m = "في الورقة رقم قد يكون مؤقتاً. راجعه قبل الرفع."; await Stop(p, "review", new { st = "review", nums = unsure.Take(50).Select(u => new { path = u.Path, old = u.Old, @new = u.New }) }, m); continue;
                }
                var bas = new JsonArray(p.Base.Where(b => !Blind.Contains((string)b![0]!)).Select(b => (JsonNode)new JsonArray((string)b![0]!, map.Key((string)b[1]!), b[2]?.DeepClone(), b[3]?.DeepClone())).ToArray());
                var body = new JsonObject { ["rid"] = p.Rid, ["fn"] = p.Fn, ["args"] = NoVer(args), ["base"] = bas, ["del"] = await DelsAsync(p.Rid, ct), ["tabs"] = new JsonArray(p.Made.Select(m => (string)m!["t"]!).Distinct().Where(t => !Blind.Contains(t)).Select(t => (JsonNode)JsonValue.Create(t)!).ToArray()), ["at"] = p.At, ["device"] = "local", ["title"] = p.Title };
                _jr.Append(new { e = "sending", rid = p.Rid }); await SetUpAsync(p.Rid, new { st = "sending", pick }, null);
                try
                {
                    using var d = await api.RpcAsync("offw_push", new { p = body }, tok, CancellationToken.None); var r = d.RootElement;
                    if (r.TryGetProperty("ok", out var ok) && ok.ValueKind == JsonValueKind.True) { p = await SentAsync(p, r); done++; extra |= p.Cloud!["extra"] is JsonArray { Count: > 0 }; PairCloud(map, p, pk); continue; }
                    var cm = "تغيّر السجل على الخادم بعد كتابة الورقة. لم يُسجَّل شيء. راجع الفروق ثم ألغِ الورقة أو أعد كتابتها."; _jr.Append(new { e = "back", rid = p.Rid });
                    await Stop(p, "conflict", new { st = "conflict", conflict = r.TryGetProperty("conflict", out var cf) ? JsonNode.Parse(cf.GetRawText()) : null, pick }, cm); continue;
                }
                catch (Exception e) when (Dropped(e)) { return End("net", "انقطع الاتصال أثناء رفع الورقة. أعد الرفع عند عودة الإنترنت؛ لن تُسجَّل الورقة مرتين.", p.Ord); }   // علامة sending بتفضل
                catch (CloudApiException e)
                {
                    _jr.Append(new { e = "back", rid = p.Rid });   // رد خطأ صريح = المعاملة رجعت كلها
                    if (Missing(e)) { await SetUpAsync(p.Rid, null, null); return End("off", NoService); }
                    if (e.Status == 401 || e.Code is "PGRST301" or "PGRST303") { lock (_tok) _tok.Remove(p.Usr); await SetUpAsync(p.Rid, null, null); return End("login", "انتهت جلسة الدخول. سجّل الدخول مرة أخرى لمتابعة الرفع.", p.Ord); }
                    var why = e.Code is "57014" or "55P03" or "53300" ? "الخادم مشغول الآن. أعد المحاولة بعد قليل." : e.Text.Length > 0 ? e.Text : e.Message;
                    var sst = e.Code is "OFW01" or "OFW02" ? "conflict" : "failed"; await Stop(p, sst, new { st = sst, pick }, why); continue;
                }
            }
        }
        return End("failed", "تتغيّر الأوراق أثناء الرفع. أعد المحاولة.");
    }

    /// <summary>كل الأوراق اترفعت ⇒ صفوف الجهاز ترجع لحالة السحابة + الصفوف النهائية اللي السحابة رجّعتها، في معاملة واحدة. false = اتسجّلت ورقة جديدة في النص.</summary>
    async Task<bool> FinishAsync(CancellationToken ct)
    {
        await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); await using var tx = await c.BeginTransactionAsync(ct); await LockDirtyAsync(c, tx, ct);
        await using (var q = new NpgsqlCommand("select count(*) from mirror.offw_q where st in ('pending', 'stuck') and cloud is null", c, tx)) if ((long)(await q.ExecuteScalarAsync(ct))! > 0) return false;
        var sent = await PapersAsync("st = 'pending' and cloud is not null", ct); var pk = await PksAsync(c, ct);
        // جداول السحابة ما بترجّعهاش (إعدادات) ⇒ قيمة الورقة تفضل على الجهاز لحد المزامنة، بدل ما ترجع للقديم
        var keep = new List<(string t, string? a)>(); await using (var q = new NpgsqlCommand("select distinct on (x.t, x.k) x.t, x.a::text from mirror.offw_chg x join mirror.offw_q q using (rid) where q.st = 'pending' and x.t = any ($1) order by x.t, x.k, x.id desc", c, tx))
        { q.Parameters.AddWithValue(Blind.Except(_cfg.ExcludeTables).ToArray()); await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) keep.Add((r.GetString(0), r.IsDBNull(1) ? null : r.GetString(1))); }
        await UndoAsync(c, tx, null, 0);
        await Exec(c, tx, "set local session_replication_role = replica; set local search_path = public, extensions; set local timezone = 'UTC'", ct); var ds = new DeltaSync(_conn, _cfg.ExcludeTables, _log); var map = new IdMap(); var notes = new List<string>();
        foreach (var g in keep.Where(x => x.a != null).GroupBy(x => x.t)) if (await ds.MetaPublicAsync(c, tx, g.Key) is { pk.Length: > 0 } km) { using var d = JsonDocument.Parse("[" + string.Join(",", g.Select(x => x.a)) + "]"); await ds.UpsertPublicAsync(c, tx, g.Key, km, d.RootElement.EnumerateArray().ToList(), notes); }
        foreach (var p in sent)
        {
            var put = p.Cloud!["made"]!.AsArray().Concat(p.Cloud["upd"] as JsonArray ?? new()).Where(x => x!["a"] is JsonObject && !IsSoft((string)x["t"]!, (string)x["k"]!)).GroupBy(x => (string)x!["t"]!).ToDictionary(g => g.Key, g => g.GroupBy(x => (string)x!["k"]!).Select(x => x.Last()).ToList());   // صف اتمسح واتكتب تاني بيظهر في الاتنين
            var del = p.Base.Where(b => b![3]?.ToString() == "1" && b[2] != null).GroupBy(b => (string)b![0]!).ToDictionary(g => g.Key, g => g.Select(b => map.Key((string)b![1]!)).ToList());   // المفتاح ممكن يكون مؤقت من ورقة قبلها
            foreach (var t in put.Keys.Union(del.Keys))
            {
                if (_cfg.ExcludeTables.Contains(t) || await ds.MetaPublicAsync(c, tx, t) is not { pk.Length: > 0 } m) continue;
                var keys = (del.TryGetValue(t, out var dk) ? dk : new()).Concat(put.TryGetValue(t, out var pr) ? pr.Select(x => (string)x!["k"]!) : Array.Empty<string>()).Distinct().ToList(); if (keys.Count > 0) await ds.DeletePublicAsync(c, tx, t, m, keys);
                if (pr != null) { using var d = JsonDocument.Parse(new JsonArray(pr.Select(x => x!["a"]!.DeepClone()).ToArray()).ToJsonString()); await ds.UpsertPublicAsync(c, tx, t, m, d.RootElement.EnumerateArray().ToList(), notes); }
            }
            PairCloud(map, p, pk);
        }
        await Exec(c, tx, "set local session_replication_role = origin; update mirror.offw_q set st = 'done', ended_at = now(), up = null, err = null where st = 'pending' and cloud is not null", ct);
        // الجهاز سبق مؤشره في الجداول دي ⇒ التحديث المستمر يراجعها من الليلة
        await using (var q = new NpgsqlCommand("delete from mirror.state where k = any (select 'live:' || x from unnest($1::text[]) x)", c, tx)) { q.Parameters.AddWithValue(sent.SelectMany(p => p.Base.Select(b => (string)b![0]!)).Distinct().ToArray()); await q.ExecuteNonQueryAsync(ct); }
        await BumpUiAsync(c, tx); await tx.CommitAsync(CancellationToken.None);
        foreach (var p in sent) _jr.Append(new { e = "end", rid = p.Rid, st = "done" }); _log($"أوفلاين: اكتمل رفع {sent.Count} ورقة، وصفوف الجهاز بقت زي السحابة"); return true;
    }

    /// <summary>قرارات المراجعة على الأرقام الملتبسة: مكان ⇒ بدّل/سيبه.</summary>
    public async Task<(bool ok, string msg)> PickAsync(string rid, Dictionary<string, bool> pick)
    {
        if (!Guid.TryParse(rid, out var g)) return (false, "رقم غير صالح"); await using var c = new NpgsqlConnection(_conn); await c.OpenAsync();
        await using var q = new NpgsqlCommand("update mirror.offw_q set up = jsonb_build_object('st', 'picked', 'pick', coalesce(up -> 'pick', '{}') || $2::jsonb), err = null where rid = $1 and st = 'pending' and cloud is null and up ->> 'st' = 'review'", c); q.Parameters.AddWithValue(g); q.Parameters.AddWithValue(JsonSerializer.Serialize(pick));
        if (await q.ExecuteNonQueryAsync() != 1) return (false, "الورقة ليست في انتظار المراجعة."); ClearUp(); return (true, "");
    }

    static readonly JsonSerializerOptions Plain = new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    // ── شاشة المراجعة ──
    /// <summary>فروق ورقة: الحقول اللي اتغيّرت بس (قبل/بعد)، وعند التعارض نسخة السحابة جنبهم.</summary>
    public async Task<JsonObject> DiffAsync(string rid, CancellationToken ct = default)
    {
        var res = new JsonObject { ["ok"] = false }; if (!Guid.TryParse(rid, out var g)) return res; var p = (await PapersAsync($"rid = '{g}'", ct)).FirstOrDefault(); if (p == null) return res;
        var cf = new Dictionary<string, JsonNode?>(StringComparer.Ordinal); if (p.Up?["conflict"] is JsonArray ca) foreach (var x in ca) cf[x![0] + "\0" + x[1]] = x.AsArray().Count > 2 ? x[2] : null;
        var rows = new JsonArray(); int more = 0; await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct); var hdr = new Dictionary<string, JsonArray>(StringComparer.Ordinal);
        await using (var e = new NpgsqlCommand("select to_regclass('public.store_meta') is not null and exists (select 1 from pg_attribute where attrelid = to_regclass('public.store_meta') and attname = 'hdr')", c)) if (await e.ExecuteScalarAsync(ct) is true)
            await using (var q = new NpgsqlCommand("select tbl, hdr::text from public.store_meta where hdr is not null", c)) await using (var r = await q.ExecuteReaderAsync(ct)) while (await r.ReadAsync(ct)) if (JsonNode.Parse(r.GetString(1)) is JsonArray h) hdr[r.GetString(0)] = h;
        await using (var q = new NpgsqlCommand(@"select t, k, (array_agg(b order by id))[1]::text, (array_agg(a order by id desc))[1]::text from mirror.offw_chg where rid = $1 group by t, k order by min(id)", c))
        {
            q.Parameters.AddWithValue(g); await using var r = await q.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct))
            {
                var (t, k) = (r.GetString(0), r.GetString(1)); if (IsSoft(t, k)) continue; if (rows.Count >= 60) { more++; continue; }
                var b = r.IsDBNull(2) ? null : JsonNode.Parse(r.GetString(2)) as JsonObject; var a = r.IsDBNull(3) ? null : JsonNode.Parse(r.GetString(3)) as JsonObject; if (b == null && a == null) continue;
                var hit = cf.TryGetValue(t + "\0" + k, out var cl); var now = cl as JsonObject; var f = new JsonArray();
                // سجل المخزن (store_rows) = مصفوفة خانات ⇒ كل خانة باسم عمودها؛ وفي باقي الجداول raw نسخة مكررة من نفس الحقول
                if (t == "store_rows") { var hd = hdr.TryGetValue(k.Split('|')[0], out var hh) ? hh : null; b = Cells(b, hd); a = Cells(a, hd); now = Cells(now, hd); }
                foreach (var n in (b ?? a)!.Select(x => x.Key).Union((a ?? b)!.Select(x => x.Key)))
                {
                    string V(JsonObject? o) => o == null || o[n] is not { } v ? "" : Cut(v is JsonValue ? v.ToString() : v.ToJsonString(Plain)); var (x, y, z) = (V(b), V(a), V(now));
                    if (n is "ord" or "chg" or "raw" or "seq" || (x == y && (!hit || now == null || z == x)) || (b == null && y.Length == 0) || (a == null && x.Length == 0)) continue;
                    f.Add(new JsonObject { ["n"] = n, ["b"] = x, ["a"] = y, ["c"] = hit && now != null ? z : null });
                }
                rows.Add(new JsonObject { ["t"] = t, ["k"] = k, ["op"] = b == null ? "I" : a == null ? "D" : "U", ["conflict"] = hit, ["gone"] = hit && now == null, ["f"] = f });
            }
        }
        res["ok"] = true; res["rows"] = rows; res["more"] = more; res["warn"] = new JsonArray((await WarnAsync(p, c, ct)).Select(x => (JsonNode)JsonValue.Create(x)!).ToArray()); return res;
        static JsonObject? Cells(JsonObject? o, JsonArray? hd)
        {
            if (o?["raw"] is not JsonArray w) return o; var x = new JsonObject(); for (int i = 0; i < w.Count; i++) { var n = hd != null && i < hd.Count ? hd[i]?.ToString() ?? "" : ""; if (n.Length == 0 || x.ContainsKey(n)) n = (n + " خانة " + (i + 1)).Trim(); x[n] = w[i]?.DeepClone(); } return x;
        }
        static string Cut(string s) => s.Length > 300 ? s[..300] + "…" : s;
    }
    /// <summary>كل التنبيهات قبل الرفع.</summary>
    public async Task<List<(long ord, string title, List<string> msgs)>> CheckAsync(CancellationToken ct = default)
    {
        var l = new List<(long, string, List<string>)>(); await using var c = new NpgsqlConnection(_conn); await c.OpenAsync(ct);
        foreach (var p in await PapersAsync("st = 'pending' and cloud is null", ct)) { var w = await WarnAsync(p, c, ct); if (w.Count > 0) l.Add((p.Ord, p.Title, w)); } return l;
    }
    /// <summary>قرارات المالك 3 و4: تنبيه من غير منع — سعر الورقة غير سعر السحابة، والخزنة بالسالب شاملة الأوراق.</summary>
    async Task<List<string>> WarnAsync(Paper p, NpgsqlConnection c, CancellationToken ct)
    {
        var l = new List<string>(); if (p.St != "pending" || p.Cloud != null) return l;
        foreach (var x in p.Made.Where(m => (string)m!["t"]! == "gl_lines").Select(m => m!["a"]!).GroupBy(a => a["currency"]?.ToString() ?? ""))
            foreach (var rt in x.Select(a => decimal.TryParse(a["fx_rate"]?.ToString(), System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0).Where(v => v > 1).Distinct())
                if (Rates.TryGetValue(x.Key, out var now) && now != rt) l.Add($"سعر {x.Key} في الورقة {rt:0.####}، والسعر الحالي على الخادم {now:0.####}. ستُرفع الورقة بسعرها.");
        var acc = p.Made.Where(m => (string)m!["t"]! == "gl_lines").Select(m => m!["a"]!["account_code"]?.ToString() ?? "").Distinct().ToArray(); if (acc.Length == 0) return l;
        await using var q = new NpgsqlCommand("select a.name, l.currency, sum(l.debit - l.credit) from public.gl_lines l join public.gl_accounts a on a.code = l.account_code where a.category = 'safe' and a.code = any ($1) and coalesce(l.status, '') not in ('ملغى', 'مسودة') group by 1, 2 having sum(l.debit - l.credit) < 0", c); q.Parameters.AddWithValue(acc);
        await using var r = await q.ExecuteReaderAsync(ct); while (await r.ReadAsync(ct)) l.Add($"رصيد «{r.GetString(0)}» على الجهاز بالسالب: \u2066{r.GetDecimal(2):#,0.##} {(r.IsDBNull(1) ? "" : r.GetString(1))}\u2069."); return l;
    }
    /// <summary>أرقام الورقة بعد الرفع: المؤقت ⇐ النهائي.</summary>
    public static List<string[]> Finals(Item x)
    {
        var l = new List<string[]>(); if (x.Made == null || x.Cloud == null) return l; using var a = JsonDocument.Parse(x.Made); using var b = JsonDocument.Parse(x.Cloud); var m = new IdMap(); m.Pair(Rows(a.RootElement), b.RootElement.TryGetProperty("made", out var bm) ? Rows(bm) : Array.Empty<(string, JsonElement)>(), _ => Array.Empty<string>());
        foreach (var e in a.RootElement.EnumerateArray().Where(e => e.GetProperty("t").GetString() == "gl_entries").Select(e => e.GetProperty("a")))
            foreach (var n in new[] { S(e, "entry_id"), S(e, "source_key") is { Length: > 4 } sk && sk.StartsWith("VCH:", StringComparison.Ordinal) ? sk[4..] : "" }) if (n.Length > 0) { var f = m.Final(n) ?? (m.Final("VCH:" + n) is { } v ? v[4..] : null); l.Add(new[] { n, f ?? n }); }
        return l; static string S(JsonElement e, string k) => e.TryGetProperty(k, out var v) ? v.ToString() : "";
    }
}

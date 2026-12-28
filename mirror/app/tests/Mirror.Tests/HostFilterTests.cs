using System.Reflection;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Mirror;
using Xunit;

namespace Mirror.Tests;

/// <summary>(0.4.3) «Bad Request - Invalid Hostname»: فلتر العناوين الجاهز في ASP.NET بيرفض طلب سليم لو الإعدادات اتعادت قرايتها في نفس اللحظة (مراقب ملفات على فولدر البرنامج كله). البوابة ليها فحص Host أشدّ (Refuse).</summary>
public class HostFilterTests
{
    [Fact]
    public async Task ReloadingConfigNeverRejectsLocalHost()
    {
        var cfg = new MirrorConfig { Port = Proc.FreePort(28766) };
        await using var gw = new Gateway(cfg, new LocalSecrets(), () => new GatewayState(), _ => { });
        await gw.StartAsync();
        var app = (WebApplication)typeof(Gateway).GetField("_app", BindingFlags.NonPublic | BindingFlags.Instance)!.GetValue(gw)!;
        var root = (IConfigurationRoot)app.Services.GetRequiredService<IConfiguration>();
        using var http = new HttpClient(); int bad = 0, n = 0; var stop = DateTime.UtcNow.AddSeconds(4);
        var rl = Task.Run(() => { while (DateTime.UtcNow < stop) root.Reload(); });
        await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(async () => { while (DateTime.UtcNow < stop) { using var r = await http.GetAsync(cfg.LocalUrl + "/_mirror/none"); Interlocked.Increment(ref n); if ((await r.Content.ReadAsStringAsync()).Contains("Invalid Hostname")) Interlocked.Increment(ref bad); } })));
        await rl; Assert.True(n > 100); Assert.Equal(0, bad);
    }
}

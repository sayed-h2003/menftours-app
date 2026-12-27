using Mirror;
using Xunit;
public class PanelGateTests
{
    [Fact] public void VersionTextShowsNumberAndNewer()
    {
        Assert.Equal("نسخة الويندوز " + MirrorConfig.Version, PanelGate.VerText("")); Assert.Equal("نسخة الويندوز " + MirrorConfig.Version, PanelGate.VerText(null));
        Assert.Equal("نسخة الويندوز " + MirrorConfig.Version + " (متاح 9.9.9)", PanelGate.VerText("9.9.9"));
    }
    [Fact] public void AdminProbeLooksInsideWrapperFrame() { Assert.Contains("getElementById('app')", PanelGate.AdminJs); Assert.DoesNotContain("\"", PanelGate.AdminJs); }
}

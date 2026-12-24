# Local Mirror — سائق الواجهة لاختبار ويندوز (UI Automation): عملية واحدة بتقرا أوامر JSON من stdin وبترد بسطر OK/ERR
#   {"op":"fill","id":"link","v":"…"} · {"op":"click","name":"ابدأ"} · {"op":"msg","btn":"yes|no|ok"} · {"op":"file","v":"C:\\…"} · {"op":"shot","v":"x.png"} · {"op":"has","name":"…"} · {"op":"texts"}
$ErrorActionPreference = "Stop"
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public static class U{[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,string l);}'
[U]::SetProcessDPIAware() | Out-Null
Add-Type @'
using System; using System.Text; using System.Linq; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Dlg {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, P p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  static string C(IntPtr h) { var s = new StringBuilder(128); GetClassName(h, s, 128); return s.ToString(); }
  static List<IntPtr> Tops(uint[] ids) { var o = new List<IntPtr>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (ids.Contains(p) && IsWindowVisible(h) && C(h) == "#32770") o.Add(h); return true; }, IntPtr.Zero); return o; }
  static List<IntPtr> Kids(IntPtr h) { var o = new List<IntPtr>(); EnumChildWindows(h, (k, l) => { o.Add(k); return true; }, IntPtr.Zero); return o; }
  public static IntPtr[] FileBox(uint[] ids) { foreach (var w in Tops(ids)) foreach (var k in Kids(w)) if (C(k) == "Edit" && C(GetParent(k)) == "ComboBox" && C(GetParent(GetParent(k))) == "ComboBoxEx32") return new[] { w, k }; return null; }
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
  public static IntPtr MsgButton(uint[] pids, int[] ids) { foreach (var w in Tops(pids)) { var b = Kids(w).Where(k => C(k) == "Button").ToList(); if (ids.Contains(1) && b.Count != 1) continue; foreach (var k in b) if (ids.Contains(GetDlgCtrlID(k))) return k; } return IntPtr.Zero; }
  public static string Dump(uint[] ids) { return string.Join(" || ", Tops(ids).Select(w => string.Join(",", Kids(w).Select(C).Distinct()))); }
}
'@
$A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
function Wins { $ids = @(Get-Process SmartManagerMirror -ErrorAction SilentlyContinue | ForEach-Object Id); @($A::RootElement.FindAll($T::Children, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $ids -contains $_.Current.ProcessId }) }
function Find([scriptblock]$f, [int]$sec = 20) {
  $end = (Get-Date).AddSeconds($sec)
  do { foreach ($w in Wins) { foreach ($e in $w.FindAll($T::Subtree, [System.Windows.Automation.Condition]::TrueCondition)) { try { if (& $f $e.Current) { return $e } } catch { } } }; Start-Sleep -Milliseconds 300 } while ((Get-Date) -lt $end)
  return $null
}
function Press($e) { $h = [IntPtr]$e.Current.NativeWindowHandle; if ($h -ne [IntPtr]::Zero) { [U]::PostMessage($h, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null } else { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() } }   # BM_CLICK من غير انتظار (الزر ممكن يفتح نافذة)
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $c = $line | ConvertFrom-Json; $r = ""
    switch ($c.op) {
      "fill"  { $names = @{ link = "رابط البرنامج"; user = "اسم المستخدم"; pw = "كلمة السر"; dir = "فولدر النسخ" }; $n = $names[$c.id]; $e = Find { param($x) $x.ControlType.ProgrammaticName -eq "ControlType.Edit" -and ($x.AutomationId -eq $c.id -or $x.Name -eq $n) }; if (!$e) { throw "مفيش خانة $($c.id)" }; [U]::SendMessage([IntPtr]$e.Current.NativeWindowHandle, 0x000C, [IntPtr]::Zero, [string]$c.v) | Out-Null }
      "click" { $e = Find { param($x) $x.ControlType.ProgrammaticName -eq "ControlType.Button" -and $x.Name -eq $c.name -and $x.IsEnabled }; if (!$e) { throw "مفيش زرار $($c.name)" }; Press $e }
      "msg"   {   # Win32 مباشرة: MessageBox (#32770) من غير خانة ملف ⇒ رقم الزرار (نعم 6 · لا 7 · موافق 1/2)
        $ids = @(Get-Process SmartManagerMirror | ForEach-Object Id); $n = [int[]]@{ yes = @(6); no = @(7); ok = @(1, 2) }[$c.btn]; $end = (Get-Date).AddSeconds(60); $h = [IntPtr]::Zero
        do { $h = [Dlg]::MsgButton([uint32[]]$ids, $n); if ($h -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 300 } } while ($h -eq [IntPtr]::Zero -and (Get-Date) -lt $end)
        if ($h -eq [IntPtr]::Zero) { throw ("مفيش رسالة $($c.btn) · " + [Dlg]::Dump([uint32[]]$ids)) }
        Start-Sleep -Milliseconds 400; [U]::PostMessage($h, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
      "file"  {   # Win32 مباشرة: نافذة ويندوز القياسية (#32770) ⇒ خانة الاسم ⇒ IDOK
        $ids = @(Get-Process SmartManagerMirror | ForEach-Object Id); $end = (Get-Date).AddSeconds(30); $h = $null
        do { $h = [Dlg]::FileBox([uint32[]]$ids); if (!$h) { Start-Sleep -Milliseconds 400 } } while (!$h -and (Get-Date) -lt $end)
        if (!$h) { throw ("مفيش نافذة اختيار ملف · " + [Dlg]::Dump([uint32[]]$ids)) }
        Start-Sleep -Milliseconds 800; [U]::SendMessage($h[1], 0x000C, [IntPtr]::Zero, [string]$c.v) | Out-Null; Start-Sleep -Milliseconds 500
        [U]::PostMessage($h[0], 0x0111, [IntPtr]1, [IntPtr]::Zero) | Out-Null }
      "has"   { $e = Find { param($x) $x.Name -like "*$($c.name)*" } ([int]($c.sec ?? 20)); $r = [string][bool]$e }
      "texts" { $r = (@(foreach ($w in Wins) { foreach ($e in $w.FindAll($T::Subtree, [System.Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.ControlType.ProgrammaticName -in "ControlType.Text", "ControlType.Window") { $e.Current.Name } } catch { } } }) | Where-Object { $_ } | Select-Object -Unique) -join " | " -replace "\s+", " " }
      "front" { $w = @(Wins | Where-Object { $_.Current.Name -like "*$($c.name)*" })[0]; if ($w) { [U]::SetForegroundWindow([IntPtr]$w.Current.NativeWindowHandle) | Out-Null } }
      "clickat" { $e = Find { param($x) $x.Name -like "*$($c.name)*" } 60; if (!$e) { throw "مفيش $($c.name)" }; $b = $e.Current.BoundingRectangle; [U]::PostMessage([IntPtr]$e.Current.NativeWindowHandle, 0x0201, [IntPtr]1, [IntPtr]0x000A000A) | Out-Null; [U]::PostMessage([IntPtr]$e.Current.NativeWindowHandle, 0x0202, [IntPtr]::Zero, [IntPtr]0x000A000A) | Out-Null }
      "shot"  { Start-Sleep -Milliseconds 400; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $m = [System.Drawing.Bitmap]::new($b.Width, $b.Height); $g = [System.Drawing.Graphics]::FromImage($m); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $m.Save($c.v); $g.Dispose(); $m.Dispose() }
      default { throw "أمر مش معروف" }
    }
    [Console]::Out.WriteLine("OK " + $r)
  } catch { [Console]::Out.WriteLine("ERR " + ($_.Exception.Message -replace "\r?\n", " ")) }
}

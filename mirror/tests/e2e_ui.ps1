# Local Mirror — سائق الواجهة لاختبار ويندوز (UI Automation): عملية واحدة بتقرا أوامر JSON من stdin وبترد بسطر OK/ERR
#   {"op":"fill","id":"link","v":"…"} · {"op":"click","name":"ابدأ"} · {"op":"msg","btn":"yes|no|ok"} · {"op":"file","v":"C:\\…"} · {"op":"shot","v":"x.png"} · {"op":"has","name":"…"} · {"op":"texts"}
$ErrorActionPreference = "Stop"
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public static class U{[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,string l);}'
[U]::SetProcessDPIAware() | Out-Null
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
      "msg"   { $id = @{ yes = "6"; no = "7"; ok = "2" }[$c.btn]; $e = Find { param($x) $x.ControlType.ProgrammaticName -eq "ControlType.Button" -and ($x.AutomationId -eq $id -or ($c.btn -eq "ok" -and $x.AutomationId -eq "1")) } 60; if (!$e) { throw "مفيش رسالة $($c.btn)" }; Press $e }
      "file"  { $e = Find { param($x) $x.AutomationId -eq "1148" -and $x.ControlType.ProgrammaticName -eq "ControlType.Edit" }; if (!$e) { throw "مفيش نافذة اختيار ملف" }; $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue([string]$c.v); $o = Find { param($x) $x.AutomationId -eq "1" -and $x.ClassName -eq "Button" }; Press $o }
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

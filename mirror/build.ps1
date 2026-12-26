# Smart Manager Local Mirror — بناء النسخة المحمولة لويندوز 10/11 x64 (نفس أسلوب signer\build.ps1)
#   powershell -ExecutionPolicy Bypass -File mirror\build.ps1 -PgZip <postgresql-17.x-windows-x64-binaries.zip> -PostgrestZip <postgrest-v12.2.12-windows-x86-64.zip>
#   ⇒ dist\mirror\SmartManagerMirror\  = SmartManagerMirror.exe (مستقل عن .NET) + db\ + vendor\files + app\index_web.html + guide\ (Guide-AR.html) + pgsql\ + postgrest\
#      + SmartManagerMirror-portable.zip (+ .sha256) + VERSION
# المتطلبات: .NET 8 SDK (مايكروسوفت) · node (لـ vendor\fetch.mjs) · tar (موجود في ويندوز 10)
#   فحص جاهزية من غير بناء (المعلم 4): powershell -ExecutionPolicy Bypass -File mirror\build.ps1 -Check [-PgZip …] [-PostgrestZip …]
param([string]$PgZip = "", [string]$PostgrestZip = "", [switch]$SkipVendor, [switch]$Check, [switch]$NoZip)   # -NoZip: الفولدر بس (GitHub بيضغطه بنفسه في الـartifact)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
if ($Check) {
  # ── قائمة فحص قبل البناء/التشغيل على ويندوز — بتطبع ✔/✖ وما بتبنيش حاجة ──
  $bad = 0
  function Row([bool]$ok, [string]$what, [string]$hint = "") { if ($ok) { Write-Host ("  ✔ " + $what) -ForegroundColor Green } else { Write-Host ("  ✖ " + $what + ($(if ($hint) { "  — " + $hint } else { "" }))) -ForegroundColor Yellow; $script:bad++ } }
  Write-Host "Smart Manager Local Mirror — فحص الجاهزية (dry-run)" -ForegroundColor Cyan
  Row ([Environment]::Is64BitOperatingSystem) "ويندوز 64-bit" "النسخة بتتبني win-x64 بس"
  Row ([Environment]::OSVersion.Version.Build -ge 17763) ("إصدار ويندوز build " + [Environment]::OSVersion.Version.Build) "محتاج ويندوز 10 1809+ أو أحدث (WebView2)"
  $dn = (Get-Command dotnet -ErrorAction SilentlyContinue); $sdks = if ($dn) { & dotnet --list-sdks 2>$null } else { @() }
  Row ([bool]($sdks | Where-Object { $_ -match '^8\.' })) ".NET 8 SDK" "https://dotnet.microsoft.com/download/dotnet/8.0 (SDK مش Runtime)"
  Row ([bool](Get-Command node -ErrorAction SilentlyContinue)) "node (لتنزيل مكتبات الواجهة vendor\fetch.mjs)" "https://nodejs.org — أو شغّل بـ -SkipVendor لو vendor\files موجود"
  Row ([bool](Get-Command tar -ErrorAction SilentlyContinue)) "tar (فك ملفات zip بتاعة Postgres/PostgREST)" "موجود في ويندوز 10 1803+"
  Row ([bool](Get-Command Compress-Archive -ErrorAction SilentlyContinue)) "Compress-Archive (PowerShell 5+)"
  Row (Test-Path "signer\src\SmartSigner.App\assets\app.ico") "أيقونة وشعار برنامج التوقيع (signer\...\assets)" "ملفات signer\ ناقصة"
  Row (Test-Path "index_web.html") "index_web.html (الواجهة)"
  Row ((Test-Path "mirror\vendor\files\VERSIONS.txt") -or -not $SkipVendor) "مكتبات الواجهة المحلية vendor\files" "شغّل: node mirror\vendor\fetch.mjs"
  if ($PgZip) { Row (Test-Path $PgZip) ("ملف Postgres: " + $PgZip) "نزّل postgresql-17.x-windows-x64-binaries.zip من EDB" } else { Row $false "PgZip مش محدد" "النسخة المحمولة محتاجة pgsql\ — مرّر -PgZip" }
  if ($PostgrestZip) { Row (Test-Path $PostgrestZip) ("ملف PostgREST: " + $PostgrestZip) "postgrest-v12.2.12-windows-x86-64.zip من GitHub releases" } else { Row $false "PostgrestZip مش محدد" "مرّر -PostgrestZip" }
  $wv = (Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue).pv
  if (-not $wv) { $wv = (Get-ItemProperty "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue).pv }
  Row ([bool]$wv) ("WebView2 Runtime " + $wv) "موجود مع Edge في ويندوز 10/11 الحديث — وإلا Evergreen Bootstrapper من مايكروسوفت"
  $free = [math]::Round((Get-PSDrive -Name (Get-Location).Drive.Name).Free / 1GB, 1)
  Row ($free -ge 3) ("مساحة فاضية " + $free + " GB على القرص الحالي") "محتاج ≈3 GB للبناء + القاعدة + النسخ"
  $bl = $null; try { $bl = (Get-BitLockerVolume -MountPoint (Get-Location).Drive.Root -ErrorAction Stop).ProtectionStatus } catch { }
  Row ($bl -eq "On") ("BitLocker على القرص الحالي: " + $(if ($bl) { $bl } else { "غير معروف" })) "القرص اللي عليه القاعدة لازم يكون مشفّر"
  foreach ($p in 18766, 5433, 3001) { $busy = (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue); Row (-not $busy) ("المنفذ " + $p + " فاضي") "غيّر المنفذ من mirror.json لو مشغول" }
  Write-Host ($(if ($bad -eq 0) { "✔ كل حاجة جاهزة — شغّل نفس الأمر من غير -Check للبناء" } else { "⚠ " + $bad + " نقطة محتاجة تصليح قبل البناء" })) -ForegroundColor $(if ($bad -eq 0) { "Green" } else { "Yellow" })
  exit $bad
}
$env:DOTNET_CLI_TELEMETRY_OPTOUT = "1"; $env:DOTNET_NOLOGO = "1"
$ver = (Select-String -Path mirror\app\src\Mirror.Core\Config.cs -Pattern 'public const string Version = "([0-9.]+)"').Matches[0].Groups[1].Value
$out = "dist\mirror"; $app = "$out\SmartManagerMirror"
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force $app | Out-Null
# الشعار والأيقونة من برنامج التوقيع
New-Item -ItemType Directory -Force mirror\app\src\Mirror.App\assets | Out-Null
Copy-Item signer\src\SmartSigner.App\assets\app.ico, signer\src\SmartSigner.App\assets\sh_tile.png mirror\app\src\Mirror.App\assets\ -Force
dotnet publish mirror\app\src\Mirror.App\Mirror.App.csproj -c Release -o $app
if ($LASTEXITCODE) { throw "dotnet publish فشل ($LASTEXITCODE)" }
Remove-Item "$app\*.pdb", "$app\*.xml" -ErrorAction SilentlyContinue
# ملفات القاعدة + ملفات الترحيل + الواجهة + المكتبات المحلية
Copy-Item -Recurse mirror\db "$app\db"; Remove-Item -Recurse -Force "$app\db\tools" -ErrorAction SilentlyContinue
# ملفات supabase\*.sql ما بتتنسخش: البنية كلها بتيجي من السحابة في أول مزامنة
New-Item -ItemType Directory -Force "$app\app" | Out-Null; Copy-Item index_web.html "$app\app\index_web.html"
node mirror\engine\build.mjs "$app\app\engine"; if ($LASTEXITCODE) { throw "engine فشل (محتاج ملفات .gs و supabase\functions\gas و app في المستودع)" }   # محرك قراءات الحسابات من غير نت
if (-not $SkipVendor) { node mirror\vendor\fetch.mjs; if ($LASTEXITCODE) { throw "vendor فشل" } }
New-Item -ItemType Directory -Force "$app\vendor" | Out-Null; Copy-Item -Recurse mirror\vendor\files "$app\vendor\files"
# Postgres المحمول + PostgREST (اختياري — لو مش متحطين البرنامج بيدوّر في PATH)
if ($PgZip) { tar -xf $PgZip -C $app; if (-not (Test-Path "$app\pgsql\bin\postgres.exe")) { throw "pgsql\bin\postgres.exe مش موجود بعد فك $PgZip" }; Copy-Item mirror\db\ext\* "$app\pgsql\share\extension\" -Force
  # pgAdmin والتوثيق ورموز التصحيح مش محتاجينها (أكبر جزء من الحجم)
  foreach ($d in "pgAdmin 4", "doc", "include", "symbols", "StackBuilder") { Remove-Item -Recurse -Force "$app\pgsql\$d" -ErrorAction SilentlyContinue }
  Get-ChildItem "$app\pgsql" -Recurse -Include *.pdb, *.lib | Remove-Item -Force }
if ($PostgrestZip) { New-Item -ItemType Directory -Force "$app\postgrest" | Out-Null; tar -xf $PostgrestZip -C "$app\postgrest"; if (-not (Test-Path "$app\postgrest\postgrest.exe")) { throw "postgrest.exe مش موجود" } }
# دليل المالك + صوره (المعلم 3)
# (0.3.9) عامل العمليات: سكربتات البنوك/الضرائب + المشغّل (بيئة التشغيل نفسها بتتنزّل من داخل البرنامج بالبصمات)
New-Item -ItemType Directory -Force "$app\tools" | Out-Null; foreach ($t in "bm", "vat", "opsw") { Copy-Item -Recurse "tools\$t" "$app\tools\$t"; Remove-Item -Recurse -Force "$app\tools\$t\node_modules" -ErrorAction SilentlyContinue }
Copy-Item -Recurse mirror\guide "$app\guide"
Copy-Item mirror\guide\Guide-AR.html "$out\Guide-AR.html"
"portable" | Set-Content "$app\portable.txt"
$ver | Set-Content "$out\VERSION"
$long = Get-ChildItem $app -Recurse -File | ForEach-Object { $_.FullName.Substring((Resolve-Path $app).Path.Length) } | Sort-Object Length -Descending | Select-Object -First 1
Write-Host ("أطول مسار جوه الفولدر: " + $long.Length + " حرف")   # لازم يفضل بعيد عن 260 بعد إضافة مسار فولدر المالك
if ($NoZip) { Write-Host "✔ $app — النسخة $ver"; exit 0 }
Compress-Archive -Path "$app\*" -DestinationPath "$out\SmartManagerMirror-portable.zip" -Force
(Get-FileHash "$out\SmartManagerMirror-portable.zip" -Algorithm SHA256).Hash.ToLower() + "  SmartManagerMirror-portable.zip" | Set-Content "$out\SmartManagerMirror-portable.zip.sha256"
Write-Host "✔ dist\mirror — النسخة $ver"

# Local Mirror — السحابة الوهمية على ويندوز (اختبار CI بس): Postgres على 5933 + PostgREST على 3902 في فولدر لوحده، من cloud_mini.sql (بنية وبيانات مخترعة).
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$Dir, [Parameter(Mandatory)][string]$MirrorHost)
$ErrorActionPreference = "Stop"; $bin = "$App\pgsql\bin"
$env:SMM_CONFIG = "$Dir\mirror.json"; $env:PGCLIENTENCODING = "UTF8"
New-Item -ItemType Directory -Force $Dir | Out-Null
@{ port = 18966; pgPort = 5933; postgrestPort = 3902; mode = "local"; dbName = "smp_local"; pgBinDir = $bin; postgrestPath = "$App\postgrest\postgrest.exe" } | ConvertTo-Json | Set-Content -Encoding utf8NoBOM $env:SMM_CONFIG
& $MirrorHost anon | Out-Null; if ($LASTEXITCODE) { throw "mirror-host ⇒ $LASTEXITCODE" }   # بيعمل secrets.dat (قيم عشوائية للاختبار)
$sec = Get-Content "$Dir\secrets.dat" -Raw | ConvertFrom-Json
& "$bin\initdb.exe" -D "$Dir\pg" -U postgres -A trust -E UTF8 --locale=C | Out-Null; if ($LASTEXITCODE) { throw "initdb ⇒ $LASTEXITCODE" }
Add-Content "$Dir\pg\postgresql.conf" "`nport = 5933`nlisten_addresses = '127.0.0.1'`nfsync = off"
# من غير وراثة إخراج: postgres بيفضل ماسك الأنابيب والخطوة ما بتخلصش
$p = Start-Process "$bin\pg_ctl.exe" -ArgumentList "-D", "$Dir\pg", "-l", "$Dir\pg.log", "-w", "start" -PassThru -WindowStyle Hidden; $null = $p.Handle
if (-not $p.WaitForExit(90000) -or $p.ExitCode) { Get-Content "$Dir\pg.log" -Tail 20 -ErrorAction SilentlyContinue; throw "pg_ctl start" }
$c = "-h", "127.0.0.1", "-p", "5933", "-U", "postgres", "-qXAt", "-v", "ON_ERROR_STOP=1"
& "$bin\psql.exe" @c -d postgres -c "create database smp_local"; if ($LASTEXITCODE) { throw "create database" }
& "$bin\psql.exe" @c -d smp_local -v "auth_pw=$($sec.AuthenticatorPw)" -v "jwt_secret=$($sec.JwtSecret)" -v test_user=mirror_test -v test_pw=mirror123 -f "$PSScriptRoot\cloud_mini.sql"; if ($LASTEXITCODE) { throw "cloud_mini.sql" }
$env:PATH = "$bin;$env:PATH"
Start-Process $MirrorHost -ArgumentList "postgrest" -WindowStyle Hidden -RedirectStandardOutput "$Dir\postgrest.out" -RedirectStandardError "$Dir\postgrest.err"
for ($i = 0; $i -lt 60; $i++) { if ((Test-Path "$Dir\postgrest.out") -and (Get-Content "$Dir\postgrest.out" -Raw) -match "READY") { Write-Host "✔ السحابة الوهمية جاهزة"; return }; Start-Sleep 1 }
throw "PostgREST السحابة الوهمية ما اشتغلش"

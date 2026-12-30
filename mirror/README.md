# Smart Manager — النسخة المحلية (Local Mirror) · المعالم 1–3 (0.1.0)

نسخة كاملة من البرنامج على جهاز المالك: نفس `index_web.html` بالظبط، بتشتغل على **Postgres محمول + PostgREST** على الجهاز، بتتحدّث ليلياً من السحابة من غير أي تغيير فيها، وبتعمل نسخة يومية `pg_dump` لفولدر/هارد خارجي بصفر خروج من Supabase. أوفلاين = قراءة. التصميم المعتمد: `docs/LOCAL_MIRROR_DESIGN.md`.

```
mirror/
├─ app/            .NET 8 — Mirror.sln
│  ├─ src/Mirror.Core/   المنطق كله (net8.0، اتبنى واتاختبر على لينكس): Config · Secrets/JWT · Gateway (Kestrel) · Render (0.3.7 طابور التحويل المحلي) · RenderWorker (0.3.8 خدمة التحويل للسحابة) · Ops (0.3.9 عامل العمليات) · Services (postgres/postgrest) · DbInit · DeltaSync · CloudSource/CloudSync (المعلم 2) · AutoUpdate (المعلم 3) · Backup · Scheduler · Online
│  ├─ src/Mirror.Host/   مُشغّل طرفية لنفس المنطق (اختبار لينكس + تشخيص ويندوز)
│  ├─ src/Mirror.App/    برنامج ويندوز WinForms + WebView2 (أيقونة جنب الساعة، لوحة حالة، إعدادات، نافذة البرنامج) — بيتبني من لينكس بـSDK مايكروسوفت أو من `.github/workflows/mirror-build.yml` على ويندوز
│  └─ tests/Mirror.Tests/ xunit: الحقنة/CDN/JWT/الاحتفاظ/الجدولة + المزامنة على Postgres حقيقي (SMM_TEST_CONN)
├─ db/             تهيئة القاعدة المحلية: ext/ (شيمات pg_cron · pg_net · supabase_vault كامتدادات مزيّفة) · 00_roles · 01_bootstrap · 02_base_schema (مولّد) · replay.sh · 99_post_replay · init_db.sh · REPLAY_NOTES.md
├─ gateway/        ملاحظات البوابة (الكود في Mirror.Core/Gateway.cs)
├─ guide/          Guide-AR.html دليل المالك بالعربي + img/ (لقطات من اختبار لينكس) — بيتنسخ في dist
├─ vendor/         manifest.json + fetch.mjs ⇒ files/ (مكتبات الـCDN العشرة + خطوط جوجل، 7.4 MB، مش في git)
├─ sync/           ملاحظات المزامنة (الكود في Mirror.Core/DeltaSync.cs)
├─ backup/         ملاحظات النسخة اليومية (الكود في Mirror.Core/Backup.cs)
├─ tests/          smoke.cjs (Playwright) · fixture.sql · linux_setup.sh
├─ build.ps1 / build.sh   بناء النسخة المحمولة لويندوز
└─ README.md
```

## إزاي بتشتغل (المرحلة 1)
1. **البرنامج** (`SmartManagerMirror.exe`، محمول في فولدر) بيشغّل: `pgsql\bin\postgres` (127.0.0.1:5433) ⇒ `postgrest.exe` (127.0.0.1:3001، دور `anon` + سر JWT محلي) ⇒ **البوابة** (127.0.0.1:18766).
2. **البوابة** بتقدّم `index_web.html` محقون فيه `window.__SUPA_PUB={url:'http://127.0.0.1:18766', anon:'<JWT محلي>'}` — نفس حقنة دالة Edge «app» حرفياً (قبل أول `<title>`) — وبتبدّل روابط الـCDN العشرة (`cdn.jsdelivr.net`, `cdnjs.cloudflare.com`, `fonts.googleapis.com/gstatic`) بنسخ محلية `/vendor/…`. `/rest/v1/*` ⇒ PostgREST المحلي · `/functions/v1/*` و`/storage/v1/*` ⇒ متصل: السحابة (بمفتاحها العام) · أوفلاين: `{offline:true}`.
3. **الدخول أوفلاين** بنفس `app_login` على `app_users` المحلي (كلمات السر مجزّأة أصلاً) — الرمز بيتوقّع بسر محلي (`app_secrets.jwt_secret` المحلي = سر PostgREST).
4. **المزامنة الليلية** (03:15 القاهرة بعد `bak.run` 02:40، أو عند أول فتح لو الجهاز كان قافل): `bak.delta(day)` ⇒ `put` upsert بالمفتاح، `end` من غير `put` ⇒ حذف، معاملة واحدة بـ `session_replication_role=replica` + مؤشر `mirror.state('sync_cursor')`. البذرة الأولى صفحات من `bak.ver` المفتوحة بميزانية لكل ليلة. **مستبعد:** الأسرار (`app_secrets`, `gas_props`…)، القياس (`perf_*`, `csn_runs`, `aud_trail`, `slow_ops`…)، الطوابير (`app_outbox`, `gl_outbox`, `bm_jobs`…) — القائمة في `mirror.json` → `excludeTables`.
5. **النسخة اليومية**: `pg_dump -Fc -Z6 --schema=public --schema=mirror` من القاعدة المحلية ⇒ `<فولدر>\smp_YYYY-MM-DD.dump` + تحقق `pg_restore --list` + احتفاظ N يوم + نسخة أول الشهر M شهر + `backup.log`. الفولدر والاحتفاظ من **الإعدادات** داخل البرنامج (داخلي أو هارد خارجي).
6. **متصل/أوفلاين** (`Online.cs`، 0.3.4 بتلات حالات): كل 30 ث طلبين خفاف مع بعض — دالة `app?v=1` (≈100 بايت) + `HEAD` على PostgREST السحابي (`app_config?limit=1` بالمفتاح العام؛ أي رد < 500 معناه إن الـAPI والقاعدة وصلوا). الاتنين ردّوا ⇒ `ok` · واحد فشل ⇒ محاولة تانية بعد 1.5 ث ثم فحص «النت شغال؟» (`netProbeUrl`، نفس رابط ويندوز msftconnecttest) ⇒ `cloud_down` (النت شغال والسحابة/القاعدة مش بترد: 5xx، مهلة، مشروع موقوف) أو `no_internet`. `Online` = `ok` بس ⇒ في `cloud_down` كمان البرنامج بيشتغل من نسخة الجهاز، والرجوع من أول فحص ناجح. الحالة والسبب في `/_mirror/status` (`net`, `netText`, `netWhy`) وشريط صغير تحت الصفحة بيقول الحالة. الوضع `auto`: متصل ⇒ نافذة البرنامج على السحابة والنسخة المحلية بتتحدّث في الخلفية · غير كده ⇒ البوابة المحلية. (0.3.5) نافذة البرنامج في `Mirror.App` بتتحوّل لوحدها بين الاتنين مع تغيّر الحالة، والضغط على الشريط = محاولة فورية. `local` = المحلي دايماً (للاختبار). اختبار الحالات: `fake_cloud.cjs --mode down|slow|503|dbdown|nonet` (أو `/_mode?m=…` وهو شغال) + `mirror-host net`.

## الأمان
- كل الخدمات على `127.0.0.1` بس + فحص `Host` ضد DNS rebinding (زي برنامج التوقيع).
- `secrets.dat` (سر JWT + كلمات سر `authenticator`/`mirror`) بيتولّد أول تشغيل ومتشفّر **DPAPI** لمستخدم ويندوز الحالي. على لينكس (اختبار بس) ملف 600 من غير تشفير — TODO.
- **مفيش `service_role` سحابي على الجهاز** — الإعدادات بترفض مفتاح فيه `role=service_role` (الاستثناء الوحيد: `ops_secrets.dat` لعامل العمليات 0.3.9 — راجع قسمه). `app_secrets`/`gas_props` ما بيتنسخوش.
- الجهاز شايل كل بيانات الشركة ⇒ BitLocker + كلمة سر ويندوز (قرار المالك).

## البناء على ويندوز 10/11 (x64)
المتطلبات مرة واحدة: .NET 8 SDK (مايكروسوفت الرسمي) · Node.js 18+ (لـ `vendor/fetch.mjs`) · [Postgres 17 محمول (zip من EDB)](https://www.enterprisedb.com/download-postgresql-binaries) · [PostgREST لويندوز](https://github.com/PostgREST/postgrest/releases) (`postgrest-vX-windows-x64.zip`) · WebView2 Runtime موجود في ويندوز 10/11.
```powershell
# من جذر المستودع
powershell -ExecutionPolicy Bypass -File mirror\build.ps1 -PgZip C:\dl\postgresql-17.12-1-windows-x64-binaries.zip -PostgrestZip C:\dl\postgrest-v12.2.12-windows-x86-64.zip
# ⇒ dist\mirror\SmartManagerMirror\  (exe + db\ + vendor\ + app\index_web.html + pgsql\ + postgrest\)  + SmartManagerMirror-portable.zip
```
الـzip بينزل على الجهاز ويتفك في فولدر (مش Program Files)، وأول تشغيل: initdb + الأدوار + الشيمات + البنية الأساسية + ملفات الترحيل (دقايق) ⇒ أيقونة جنب الساعة ⇒ «فتح البرنامج».
`mirror\build.sh` نفس الخطوات من لينكس (محتاج `DOTNET_ROOT` لـ SDK مايكروسوفت فيه WindowsDesktop — زي `signer/build.sh`).

## الإعدادات (`mirror.json` جنب البرنامج — من غير أسرار)
| المفتاح | الافتراضي | المعنى |
|---|---|---|
| `port` / `pgPort` / `postgrestPort` | 18766 / 5433 / 3001 | المنافذ على 127.0.0.1 |
| `cloudUrl` / `cloudAnon` | فاضي | رابط Supabase + المفتاح العام (anon) — من الإعدادات |
| `netProbeUrl` | `http://www.msftconnecttest.com/connecttest.txt` | فحص «النت شغال؟» لما السحابة ما تردش (يفرّق `cloud_down` عن `no_internet`) — فاضي = اعتبر النت شغال لو فيه شبكة |
| `mode` | `auto` | `auto` / `local` / `cloud` |
| `backupDir` / `retentionDays` / `monthlyKeepMonths` | `backups\` / 30 / 12 | النسخة اليومية |
| `syncTime` / `syncOnStartIfMissed` / `backupAfterSync` | 03:15 / true / true | الجدولة |
| `offlineWrites` | false | التسجيل دون اتصال + شاشة المراجعة والرفع، للمالك والمدير (`docs/OFFLINE_WRITES_DESIGN.md`) |
| `offlineAutoUpload` | false | رفع تلقائي لما النت يرجع (لازم دخول على السحابة في نفس التشغيل) |
| `liveRefresh` | false | تحديث كل دقيقة (محتاج ملف 782 على السحابة) |
| `excludeTables` | قائمة | الجداول اللي ما بتتنسخش |
| `pgBinDir` / `postgrestPath` / `dataDir` / `appHtmlPath` / `vendorDir` / `migrationsDir` | جنب البرنامج | المسارات |

## التشغيل والاختبار على لينكس (اللي اتعمل هنا)
```bash
bash mirror/tests/linux_setup.sh       # Postgres من apt + PostgREST (ملف ثابت) + init_db.sh + vendor + build + tests + smoke
```
أو يدوياً: `bash mirror/db/init_db.sh` ⇒ `node mirror/vendor/fetch.mjs` ⇒ `dotnet build mirror/app/src/Mirror.Host` ⇒ `SMM_CONFIG=… mirror-host postgrest` + `mirror-host gateway --no-online` ⇒ `psql -f mirror/tests/fixture.sql` ⇒ `node mirror/tests/smoke.cjs`.
نتيجة إعادة تطبيق ملفات الترحيل على قاعدة فاضية: `mirror/db/REPLAY_NOTES.md`.

## المعلم 2 — المصدر السحابي الحقيقي (ملف `supabase/773_mirror_pull.sql` — **لسه ما اتطبّقش**)
- **في السحابة (773):** دور `mirror` (nologin — من غير كلمة سر، ممنوح لـ `authenticator` علشان PostgREST يقدر يعمل `set role mirror` من الـJWT) + دوال قراءة فقط `security definer` ممنوحة لـ `mirror` بس:
  `mirror_pull(day, op, t, k, size)` فرق ليلة بصفحات (audit_log وnotifications بيتنسخوا — الواجهة بتقراهم أوفلاين) بمؤشر (op, جدول, مفتاح): المغلق `del` الأول ثم الجديد `put` — افتراضي 500 صف وحد أقصى 1000 و≈2 MB لكل نداء (authenticator عنده statement_timeout 8s ⇒ العميل بيصغّر الصفحة عند 57014)؛ `{pending}` لو `bak.run` لسه ما اشتغلش، `{same}` لو مفيش تغيير؛ العميل بيطبّق `end` قبل `put` لنفس المفتاح · `mirror_seed_tables()` + `mirror_seed(tbl, after, size)` البذرة الأولى من الحالة المفتوحة في `bak.ver` · `mirror_hot(known)` بصمات `data_versions` ⇒ `{same}` غالباً · `mirror_schema(kind, after, size)` مخطط القاعدة كامل من `pg_catalog` (ext/types/seq/tables/idx/fn/views/fk/trg/pol) ⇒ البذرة ما بتحتاجش جهاز المالك ولا إعادة تطبيق 772 ملف · `mirror_login(user, sha256)` (لـ anon) بيلفّ `app_login` نفسه (نفس القفل 5/IP و30/اسم كل 15 د وتسجيل الفشل في `login_attempts`) ثم بيطلب صلاحية `mirror` أو `admin` وبيعيد توقيع الرمز بدور `mirror` لـ 8 ساعات زي `app_login`.
  الاستبعاد `mirror_skip`: كل `bak.skip`/`bak.skip_derived` + perf_hist/perf_daily/csn_runs/aud_trail/rx_cache2/gl_outbox/bm_jobs/vat_jobs/app_devices/login_attempts + جداول الرموز/المفاتيح print_tokens/hb_sso/tg_pg_sess/einv_sign_dev/masar_agents/cs_sheets (الواجهة مش محتاجاها أوفلاين؛ و`app_secrets`/`gas_props` مش في `bak.ver` أصلاً). `app_users` **بيتنسخ ومعاه password_hash** لأن الدخول أوفلاين محتاجه ⇒ القرص لازم يكون مشفّر (BitLocker). ملف منفصل `774_public_exec_revoke.sql` بيسحب execute من public/anon على 9 دوال داخلية (ملاحظة المراجع). مفتاح إيقاف `mirror_pull` في `_ksw_known` (مقفول ⇒ `{off:true}` وكل حاجة بتقف).
- **على الجهاز:** الإعدادات ⇒ «مستخدم المزامنة» + «كلمة سره» (بتتخزن `sha256` بس في `secrets.dat` DPAPI؛ الرمز بيتجدد لوحده). أول مزامنة: مخطط كامل (`data\schema_seed.sql` — ≈1540 عنصر) ⇒ كل ملفات `sql\` تتعلّم «مطبّقة» في `mirror.applied` ⇒ بذرة الجداول بميزانية `seedRowsPerRun` (80k صف/مزامنة؛ يدوي ×3) ⇒ المؤشر = ليلة البذرة ⇒ فرق الأيام اللي بعدها. كل ساعة `mirror_hot` (بصمات بس، بيحدّث `data_versions` المحلي؛ الصفوف ليلياً). ملاحظة: `bak.ver` بيحتفظ بالمغلق 35 يوم ⇒ لو الجهاز قفل أكتر من كده لازم بذرة جديدة (امسح `mirror.state` keys `seed:*` و`sync_cursor`).
- **اللي المالك يعمله بعد تطبيق 773:** (1) مستخدم مزامنة في `app_users` بصلاحية `mirror` (أو استخدام مستخدم admin) — `update app_users set permissions = permissions || '["mirror"]' where username = '…'` · (2) كتابة اسمه وكلمة سره مرة واحدة في إعدادات البرنامج · **مفيش كلمة سر للدور `mirror` في لوحة Supabase** — الدور nologin والدخول بالـJWT بس (لو اتقرّر اتصال مباشر بالقاعدة بالدور ده مستقبلاً: `alter role mirror login password '…'` من اللوحة، مش من ملف).
- **اختبار لينكس (اتعمل):** PostgREST محلي على قاعدة فيها 773 كـ«سحابة» (`cloudRestUrl` في mirror.json) ⇒ `mirror-host login-cloud <user>` (كلمة السر من stdin) ⇒ `sync-cloud` على قاعدة فاضية (01_bootstrap بس): مخطط 1539 عنصر/0 فشل، 181 جدول، 1195 دالة، 39 trigger، بذرة 21 جدول، فرق يوم 91 صف، `hot` ⇒ same/changed. `mirror-host sync-cloud [--no-schema|--no-seed|--no-days|--budget N]` · `hot`.

## المعلم 3 — التطابق التلقائي + دليل المالك (`Mirror.Core/AutoUpdate.cs`)
- **الواجهة:** كل 10 دقايق (وبعد كل مزامنة) نقارن `app?v=1` بإصدار `index_web.html` المحلي (`CLIENT_APP_VERSION`). السحابة أحدث ⇒ GET `functions/v1/app` (gzip) ⇒ شيل حقنة `__SUPA_PUB/__AS_EXEC__` (البوابة بتحقن بتاعتها) ⇒ تحقق إن الملف كامل وإصداره ≥ المعلن ⇒ تبديل ذرّي + `index_web.html.prev`. البوابة بتعيد التحميل تلقائياً (بتراقب mtime).
- **القاعدة — قرار المنسّق: ملفات SQL ما بتتنشرش في الريبو العام** ⇒ التطابق من كتالوج السحابة نفسه: `SchemaSync` (في `AutoUpdate.cs`) بيسحب كل أنواع `mirror_schema` (نفس اللي البذرة بتستخدمه)، بصمة md5 لكل عنصر في `mirror.state('schema_hash')`، وبيطبّق **المتغيّر/الجديد بس**: دوال/عروض `create or replace` · جداول جديدة · **أعمدة ناقصة** (`alter table … add column if not exists` من DDL الـ773؛ لو `not null` بدون default على جدول فيه صفوف ⇒ nullable + تسجيل) · فهارس/قيود/سياسات/تريجرز `if not exists` · جولات لحل الاعتماديات · **ما بيحذفش أبداً** (اللي اختفى من السحابة بيتسجّل بس). الفاشل بيتعاد الليلة الجاية ويظهر في بطاقة «البوابة» و`/_mirror/status`. التوقيت: بعد المزامنة الليلية لما إصدار السحابة يتغيّر أو كل 7 أيام أو `sync-cloud --schema-sync` (≈4 MB لكل تطابق، مش كل ليلة). بعد البذرة بتتسجّل البصمات بس.
  **الوضع اليدوي الاختياري:** أي `NNN_*.sql` المالك ينسخه في `sql\` بيتطبّق بـ `DbInit.ApplyNewAsync` (الشيمات) ويتسجّل في `mirror.applied`.
- **اختبار:** وحدات `UpdateTests` (حقنة/إصدار + تحليل أعمدة DDL) · تكامل على لينكس: خادم Edge وهمي (gzip + حقنة) ⇒ `mirror-host update --ver 4.999` ⇒ الواجهة اتبدّلت 4.938⇒4.999 ومطابقة بايت-بايت للأصل بعد شيل الحقنة، `.prev` محفوظ · `SchemaSync` ضد السحابة الوهمية: 1539 عنصر (بصمات) ⇒ بدون تغيير 0 ⇒ بعد تعديل السحابة (عمودين جديدين، دالة، فهرس، جدول) 5 متغيّر/5 اتطبّق ⇒ حذف فهرس وجدول في السحابة ⇒ gone=2 ومفيش حذف محلي.
- **فحص حي قراءة فقط بعد تطبيق 773/774** (عبر Management API read-only؛ مضيف المشروع محجوب من هنا ⇒ مفيش PostgREST/Edge حي): دور `mirror` موجود nologin وممنوح لـ authenticator · `_ksw_known` فيه `mirror_pull` · anon ممنوع من mirror_pull/seed/hot/schema ومسموح له `mirror_login` بس · authenticated ممنوع · 774: anon ما عندوش execute على الـ9 دوال · بـ claims دور mirror: `mirror_hot` ⇒ 11 مجموعة، `mirror_schema` ext 8 / seq 111 / types 1 / views 3 / tables 364 عنصر صفحة واحدة (300 KB) / fn 1000 عنصر (1.06 MB) + next · `mirror_seed_tables` ⇒ 230 جدول / 117,126 صف، as_of 2026-12-23، والجداول المستبعدة مش موجودة. `mirror_seed`/`mirror_pull` ما اتنادوش حي.
- **دليل المالك:** `mirror/guide/Guide-AR.html` (تثبيت، إعدادات، البذرة على ليالي، أوفلاين، النسخ والاسترجاع، التحديث، الأمان، المشاكل) — `build.ps1` بينسخه في `dist\mirror\` وجوه فولدر البرنامج.

- **تحضير المعلم 4:** `mirror\build.ps1 -Check` قائمة فحص جاهزية على ويندوز من غير بناء (64-bit، build، .NET 8 SDK، node، tar، الأصول، ملفات Postgres/PostgREST، WebView2، المساحة، BitLocker، المنافذ) + قسم «أول تشغيل — صفحة واحدة» في `Guide-AR.html`.

## اللي لسه (المراحل 4–5)
- **4** بناء على ويندوز واختبار على جهاز المالك + مراجعة أمنية + Guide-AR.
- **5** كتابات أوفلاين في طابور محلي ⇒ إعادة تشغيلها على السحابة (`rw_call(p_rid)`) + `local_outq` للمرحلة 3 من الوثيقة.

## البناء والاختبار على ويندوز (mirror944)
- `.github/workflows/mirror-build.yml` (الريبو الخاص بس، من غير أسرار): ينزّل Postgres/PostgREST بنسخة ثابتة + SHA-256 ⇒ `build.ps1 -NoZip` ⇒ اختبارات الوحدات ⇒ `tests/e2e_app.cjs` على البرنامج المبني ⇒ artifact `SmartManagerMirror` (7 أيام) + `screenshots`.
- السحابة الوهمية: `tests/cloud_mini.sql` (بنية وبيانات مخترعة بالكامل بتقلّد ردود `mirror_*`، من غير أي ملف من `supabase/`) + `fake_cloud.cjs` (الصفحة ودالة app و/rest/v1). على ويندوز: `cloud_windows.ps1`؛ PostgREST بتاعها بيشغّله `e2e_app.cjs` نفسه (عملية بكونسول بتموت مع نهاية خطوة الـworkflow).
- `tests/e2e_ui.ps1` = سائق UI Automation؛ `--driver` بيبدّله لبيئة تانية.
- **قراءة فقط** بطبقتين: `Gateway.IsWrite` (رفض بالاسم) + `db/98_read_only.sql` (تريجر على الجداول لأي تغيير جاي عن طريق PostgREST).
- حاجات اتعلّمناها على ويندوز: `psql` بيطلّع CRLF · `postgrest.exe` محتاج `pgsql\bin` في PATH · `pg_ctl start` بيورّث الأنابيب · أدوات Postgres ما بتفهمش المسار العربي (`WinPath`).

## الصلاحيات محلياً (0.2.1)
- **البوابة** (`Gateway.Refuse`): `Host` لازم 127.0.0.1/localhost بمنفذ البوابة · `Origin` غريب أو `Sec-Fetch-Site` غير same-origin/none ⇒ 403 قبل أي تنفيذ (وOPTIONS). مفيش `Access-Control-Allow-Origin: *`.
- **مسار القراءة من غير Apps Script** (كل نسخة محلية): `gas_props` ما بتتنسخش (أسرار)، فـ`DbInit.SeedPropsAsync` بيكتب فيها مفاتيح تشغيل ثابتة غير سرية بس (`OnFlags`/`STORE_INFO`/`GL_STORE`…) ⇒ الشاشات تقرا من القاعدة المحلية. محرك الحسابات (`app/engine`، من `node mirror/engine/build.mjs`، الإعداد `engineDir`) بيتقدّم من `GET /functions/v1/gas?web=` لمستخدم داخل بس. من غير المحرك: كشوف الحساب والخزينة وطباعة السند بتقف. الاختبار: `mirror/tests/read_routes.cjs`. لسه محتاجين نت: الإحصائيات (`getStatsData`) والمساعد الذكي وPDF من الخادم.
- **بعد كل مزامنة** تريجر `zz_mirror_bump` (98) بيحرّك `gl_chg_seq` ويفضّي `glx_balc` ⇒ الأرصدة ما بتفضلش قديمة. وكاشات القراءة (`glx_balc`, `rx_mf_c`, `hb_led`…) مسموح لها تتكتب.
- **`/rest/v1/`**: رمز مستخدم موقّع محلياً وساري ودوره authenticated. قبل الدخول `Gateway.PreLogin` بس: `app_login`، `app_store_info`، `app_dev_resume`، `app_dev_revoke` (دي كل نداءات الواجهة بالمفتاح العام؛ لو الواجهة زوّدت نداء قبل الدخول لازم يتضاف هنا وفي `97_lockdown.sql`).
- **PostgREST**: سر لوحده (`LocalSecrets.GatewaySecret`) ومن غير `db-anon-role` ⇒ منفذه المباشر بيرد 401 حتى برمز مستخدم سليم؛ البوابة بتعيد توقيع الرمز.
- **القاعدة** (`db/97_lockdown.sql`): الافتراضي المنع. المسموح = اللي في `mirror.acl` بس، وده بييجي من `mirror_schema('acl')`. **السحابة لسه ما بتبعتوش (محتاج ملف SQL بموافقة المالك)** ⇒ لحد وقتها الدخول شغال وكل دوال الشاشات بترد 403.
- الاختبار: `tests/security.cjs` (من بره على النسخة الشغالة، جوه e2e) + `GatewayTests.cs`.

## تحديث النسخة (0.4.0)
- `Mirror.Core/AppUpdate.cs`: `manifest.json` ‏(`ver,file,size,sha256,pg`) من Release ‏`win-latest` في الريبو العام ⇒ تنزيل + بصمة ⇒ تبديل الفولدر (القديم في `update/old`، ورجوع لو فشل) ⇒ إعادة تشغيل. القايمة `Keep` = بيانات الجهاز اللي ما بتتلمسش. `SMM_UPDATE_URL` للاختبار على نفس الجهاز بس.
- أيقونة واحدة (`Launch.cs`)، واللوحة من زر المدير فوق `AppWindow`.
- **(0.4.1) إشعار وتحديث تلقائي:** `UpdateWatch` (في `AppUpdate.cs`) بيفحص لوحده بعد 30 ث من قيام الخدمات ثم كل 6 ساعات (من غير نت: سطر واحد في السجل ومفيش حاجة تتغيّر) ⇒ `/_mirror/status.update {ver, newer, checked, updated}` + `mirror.json` (`updateNewer/updateChecked/updateNotified/updatePending`) ⇒ شريط فوق الصفحة للمدير (`local.js`: «تحديث الآن» = `appupdate/run` · «لاحقاً» = لحد الفتح الجاي · الإيقاف `v041_off_mirupd`) + نص زر اللوحة «تحديث النسخة (0.4.1 متاحة)» + بالون جنب الساعة مرة لكل رقم. إعداد `autoUpdateOnStart` («تحديث النسخة تلقائياً عند فتح البرنامج»، مقفول افتراضياً، في اللوحة وفي شاشة نسخة الجهاز): أول فحص بعد الفتح لقى أحدث ⇒ نفس مسار الزر، وبعد إعادة الفتح «اتحدّث البرنامج إلى …» مرة واحدة في السجل والصفحة. اختبارات: `UpdateWatchTests` (4) · `GatewayTests.StatusTellsAboutNewerWindowsBuild` · `mirror/tests/update_banner.cjs`.
- **(0.4.1b) حالة فحص التحديث** (`UpdateNewer/UpdateChecked/UpdateNotified/UpdatePending`) في ملف جانبي `mirror.update.json` جنب `mirror.json` (ضمن `Keep` فبيعدّي التبديل)، عشان `mirror.json` يفضل إعدادات المستخدم بس وما تتغيّرش بصمته من فحص دوري.

- **(0.5.0) التحديث التلقائي والبرنامج مفتوح** (بدل «6 ساعات» و«عند الفتح بس» فوق):
  - الإعداد `autoUpdate` في `mirror.json` (**مفتوح افتراضياً**؛ `autoUpdateOnStart` القديم بيتساب). مفتاح الواجهة/`Admin.cs` لسه اسمه `autoUpdateOnStart`.
  - الفحص كل 15 دقيقة. فيه أحدث ⇒ `UpdateGate.Why(IdleState)` (دالة نقية): مفيش مزامنة/نسخة احتياطية/مهمة عامل/تحويل · مفيش كتابات أوفلاين أو طوارئ مستنية · آخر طلب ضرائب ≥ 3 د · مفيش مستخدم شغال من 5 د (طلبات البوابة + ماوس/كيبورد ويندوز لما النافذة مفتوحة) · مش بين 02:30 و03:15 القاهرة. مشغول ⇒ كل دقيقة. بيتفحص تاني بعد التنزيل، وقبل التبديل بعد ما العمال يقفوا (`WorkGate`). التنزيل المتأجّل بيفضل جاهز (`update/ready.txt`).
  - نفس الرقم فشل مرتين (`failVer/fails` في `mirror.update.json`، ومنها «اتبدّل ولسه على القديم») ⇒ التلقائي يقف له + بالون، والزر شغال. فشل الشبكة ما بيتحسبش (إعادة بعد ساعة).
  - النسخة الجديدة قفلت خلال 8 ث من فتحها ⇒ `Undo` يرجّع السابقة. **ناقص:** لو وقعت بعد كده مفيش رجوع تلقائي (السابقة في `update/old`).
  - الرجوع بعد التحديث زي ما كان: جنب الساعة ⇒ `--tray` · مصغّر ⇒ `--app --min` · ظاهر ⇒ `--app`.
- **(0.4.2)** زر اللوحة كان مخفي على البرنامج الأونلاين لأنه شغال جوه إطار الغلاف (`iframe#app`) ⇒ `PanelGate.AdminJs` بيسأل الصفحة والإطار. ورقم نسخة الويندوز ظاهر في طرف الشريط لكل المستخدمين (ومعاه الأحدث لو متاح).

## أرشيف الإقرارات والفواتير الأقدم (ملف 906 · `Archive.cs`) — **غير منشور**
- بعد كل مزامنة كاملة ناجحة: الفترات الأقدم من السنة الحالية والسابقة بتتنسخ لـ`mirror.arc_row/arc_blob` (إضافة بس؛ المزامنة ومسح السحابة ما بيوصلوش ليها) ومعاها `<فولدر النسخ>\archive\arc_<نوع>_<سنة>.jsonl.gz` (ما بيتمسحش مع تنضيف النسخ، وبيرجّع الناقص بعد استرجاع نسخة أقدم). الأنواع: الفواتير وPDF الإقرارات (الأقدم) + الملفات المرفوعة وأرشيف المرتبات (كل السنين، بالأرقام القومية)، والاتنين دول بيوصلوا عن طريق `LiveSync.Extra`. اللي اتشال من السحابة بيفضل في الأرشيف (إضافة بس).
- النسخة اليومية (`pg_dump`) ما بتكررش محتوى الأرشيف طول ما ملفات `archive\` كاملة وسليمة، وبيرجع منها لوحده بعد الاسترجاع والتبديل؛ أي ملف ناقص ⇒ المحتوى بيدخل النسخة. **نسخة كل أسبوع وأول كل شهر كاملة بالأرشيف** (اسم آخر واحدة في `archive_full.txt`). نقل النسخ لجهاز تاني: معاها فولدر `archive\`، أو خد النسخة الكاملة؛ لو الاتنين مش موجودين ⇒ رسالة بالناقص بعد الاسترجاع وسطر في `backup.log`.
- **التشفير:** قاعدة الجهاز وملفات `smp_*.dump` و`archive\*.jsonl.gz` **مش مشفّرين** (زي باقي بيانات الجهاز ⇒ BitLocker). المشفّر: النسخة `.smpb` الاختيارية بكلمة سر، ومعاها دلوقتي `arc_<نوع>_<سنة>.smpb` لكل ملف أرشيف (المتغيّر بس، وهنا وفي الفولدر الإضافي) — بتتفك بـ`tools/opsw/backup_decrypt.mjs` والناتج `jsonl.gz` يتحط في `archive\`.
- صف أو محتوى تلف في القاعدة المحلية بيتصلّح لوحده من الجدول الأصلي أو من الملف.
- الجهاز بيأكد للسحابة العدد والبصمة بعد قراءة الأرشيف تاني، وبيسألها الأول عن الفترات المتوقعة ⇒ أي فترة أو صفوف ما وصلتش بتبان «ناقص». نسختين على نفس الجهاز = جهاز واحد (MachineGuid بتاع ويندوز، مش اسم الجهاز؛ من غيره مفيش تأكيد). الحالة: `data\tax_archive.json` وبطاقة «نسخة الجهاز».
- ملف اتشال من السحابة بيتفتح على الجهاز من الأرشيف عن طريق `vat_filed_get` المحلية. الإيقاف: p2 `tax_arc`.

## مهام البنوك من الجهاز من غير مفتاح خدمة (0.4.4 · ملف 917)
- `OpsBank` مفتوح افتراضياً: الجهاز بحساب مدير بيسأل `ops_dev`؛ المنفّذ واحد بس والباقي «احتياطي» (`standby`) من غير نبضة. التبديل من كارت الإعدادات.
- المنفّذ بينزّل بيئة التشغيل لوحده (~140 م.ب، محتاج 1.5 ج.ب فاضية). كل مهمة بمفتاحها المؤقت (≤100 دقيقة) على `functions/v1/bm/ops`. متغيّرات السحابة (`ops_vars`) بتغلب المحلية.
- حفظ الإعدادات يدوي ⇒ `OpsBank=false` والاختيار بقى صريح. الإقرار الضريبي لسه محتاج مفتاح الخدمة.

## المرفقات أوفلاين (0.4.3 · ملف 895 · `msgf/mf`) — **895 مطبّق 28/12 · الباقي غير منشور**
- **`Mirror.Core/Files.cs` (`FileMirror`)**: `mirror_files` (895، دور `mirror`) ⇒ قايمة bk-att · gl-att · bm-rcpt · msg-att · einv-att · logos على صفحات، و`{same}` لو مفيش جديد ⇒ تنزيل الناقص بس من `functions/v1/msgf/mf?b=&p=` برمز الجهاز (مفيش service_role). الإيقاع: بعد 45 ث من التشغيل، بعد كل مزامنة، كل ساعة، وزر المدير. 3 مع بعض · الحجم لازم يطابق، وmd5 لو eTag المخزن md5 · كتابة ذرّية · 3 محاولات في اليوم للملف اللي بيقع · الذروة 1–5: 10 ميجا للتلقائي.
- **مين يقرا:** مستخدم الرمز بيتراجع من `app_users` في كل نداء (نشط + mirror/admin/all) — إيقافه بيقفل فوراً مش بعد 8 ساعات. **bm-rcpt وmsg-att لمستخدم مزامنة مدير بس**؛ مستخدم `mirror` بس ياخد الأربعة التانية، والمخزنين دول على الجهاز: أوفلاين «هذا المرفق غير متاح دون اتصال على هذا الجهاز» · متصل ⇒ مسار السحابة القديم.
- **(900 · غير مطبّق) مرفقات Google Drive القديمة:** طول ما الرابط على Drive ما بيفتحش أوفلاين. بعد نقلها بتدخل قايمة المزامنة زي أي مرفق (`bk-att/t/mig900-…` · `gl-att/<القيد>/mig900-…`) من غير تعديل في برنامج الجهاز، وكل جهاز بينزّلها مرة واحدة (حوالي 47 م.ب تقديرياً). جدولين النقل نفسهم (`drv_mv_file`/`drv_mv_link`) مش بينزلوا للجهاز (`mirror_skip`).
- **حدود معروفة:** أي تغيير في ملف ⇒ القايمة كلها بتتبعت (609 ملف ≈ صفحة) ومسح كامل للمخازن لكل صفحة — مقبول لحد آلاف الملفات. القايمة لو اتغيّرت أثناء القراءة: 3 إعادات كل دقيقة ثم الدورة العادية. السحابة ترتيبها `en_US.UTF-8` ⇒ أي ترقيم لازم `collate "C"` صريحة، والاختبار بيشتغل على en_US.
- **على القرص:** `data/files/<مخزن>/<xx>/<md5 المسار>-<md5 البصمة>.bin` + `index.json` (الأسماء الأصلية في الفهرس بس). **من غير تشفير، زي قاعدة الجهاز** ⇒ BitLocker. اللي اتحذف من السحابة ما بيتفتحش فوراً وبيتمسح بعد 30 يوم.
- **`FilesHttp.cs`**: نفس المسارات اللي الواجهة بتناديها. الصلاحية: bk-att/gl-att = نص سياسات `storage.objects` الحية (بيوصل مع القايمة) بيتقيّم على القاعدة المحلية بدور `authenticated` ورمز المستخدم في معاملة قراءة؛ الرسائل/الإيصالات/الفواتير = `msg_att_get_ok`/`bm_rcpt_get_ok`/`einv_ok`+`einv_att_ok`. أي خطأ ⇒ رفض. متصل والملف ناقص ⇒ بيتنزّل وقتها بعد فحص الصلاحية. `97_lockdown.sql`: `usage` على schema `auth` لدور authenticated (زي السحابة — من غيرها `app_has` بتقع).
- **الإعدادات:** `filesSync` (مفتوح افتراضياً) · `filesMaxMb` 4096 · `filesMinFreeMb` 1024. الإيقاف من السحابة: `p2.mirror_files=false` (بيوقف التنزيل بس). السحابة من غير 895/`mf` ⇒ سطر واحد في السجل والسلوك زي 0.4.2.
- **النسخة اليومية:** `attachments/` جنب ملفات `smp_*.dump` — الجديد بس، والمحذوف بيفضل مدة الاحتفاظ (30 يوم على الأقل)، والاسترجاع بيرجّع الناقص. النسخة المشفّرة `.smpb` من غير المرفقات.
- **بره النطاق:** رفع مرفق جديد أوفلاين · ملفات Google Drive القديمة (بتحتاج نت) · فتح مرفوعات الإقرارات (`tax_file`) من مسار المرفقات (بتوصل الجهاز مع أرشيف 906) · شعارات نوافذ الطباعة المنبثقة أوفلاين.
- **الاختبار:** `tools/mfiles_pg/run.sh <schema.sql>` (895) · `mirror/tests/msgf_mf.mjs` · `FilesTests.cs` · `tools/mfiles_pg/e2e.sh <schema.sql> <data.sql> <postgrest>` (سحابة محلية بكود msgf الحقيقي ⇒ جهاز ⇒ الواجهة).

## الإعدادات من جوه البرنامج (0.3.6)
- **الواجهة:** تبويب «🖥️ نسخة الجهاز (Windows)» في شاشة الإعدادات (`index_web.html` · `svcCard-mirror` + مجموعة `mirror` في `ST_GROUPS_` + دوال `mirs*_`) — بيظهر بس لما `window.__MIRROR_LOCAL__` (حقنة البوابة) و`hasPermission('admin')`. بيعمل كل اللي لوحة WinForms بتعمله: الحالة (الخدمات · الاتصال بتلات حالات · الإصدار · حجم البيانات · آخر مزامنة/نسخة) · مزامنة الآن · نسخة الآن · فحص التطابق · النسخ + استرجاع (معاينة ثم تأكيد) · اختصارات سطح المكتب · التشغيل مع ويندوز · إعدادات الجهاز (رابط/عنوان/مفتاح السحابة، مستخدم المزامنة وكلمة سره للكتابة بس) · ذيل السجل · إعادة تشغيل الخدمات. الإيقاف: `localStorage.v959_off_mirs='1'`.
- **البوابة (`Mirror.Core/Admin.cs`):** `GET /_mirror/admin/state|log` · `POST /_mirror/admin/{sync,backup,check,restart,panel,appupdate/check,appupdate/run,shortcuts,autostart,settings,restore,restore/apply}`. الشروط كلها: الطلب من 127.0.0.1 + `Gateway.Refuse` (Host/Origin/Sec-Fetch-Site) + رمز مستخدم موقّع محلياً وساري فيه `perms` admin/all + تأكيد من `app_users` المحلي (active + admin/all؛ القاعدة مش بترد ⇒ الرمز كفاية) + أي POST لازم JSON ومعاه `X-Requested-With: SmartManagerMirror`. الاسترجاع بالاسم بس من فولدر النسخ، وعلى خطوتين برمز تأكيد لمرة واحدة (10 دقايق). الردود من غير أي سر (كلمة السر بتتخزن بصمة ولا بترجع، المفتاح العام آخر 4، والسجل بيتنضّف من أي رمز/هاش).
- **قناة التحكم `IMirrorHost`:** البوابة شغالة جوه عملية `Mirror.App` نفسها ⇒ `MainForm` بينفّذ الواجهة (نفس دوال الزراير: `RunSyncAsync` · `BackupService` · `CloudSync.CheckAsync` · `WshShortcutWriter` · `WinReg` · الاسترجاع والتبديل مع إيقاف/تشغيل PostgREST) — مفيش IPC. `Mirror.Host` (لينكس) من غير مضيف ⇒ الأوامر 503 والحالة/الإعدادات شغالين. نافذة WinForms فضلت للتجهيز الأول وفيها سطر بيشاور على التبويب.
- **الاختبار:** `AdminTests.cs` (5) · `tools/mirsettings959_smoke.cjs` (16، بوابة وهمية) · `smoke.cjs` بـ`SMOKE_MIRS=1` جوه `e2e_app.cjs` على ويندوز (التبويب موجود و«مزامنة الآن» منه بتكتب سطر في السجل).

## التحويل إلى PDF/صورة من الجهاز (0.3.7)
- **قرار المالك 25/12:** محرك تحويل PDF جوه برنامج الويندوز لنسخة الويندوز بس — **نسخة السحابة زي ما هي على Apps Script** (`?conv=1` ⇒ `_convHook_`) وتحويلات البوتات/الطوابير برضه على السحابة.
- **المحرك (`Mirror.App/RenderEngine.cs`):** WebView2 **مخفي** (نافذة بلا إطار خارج الشاشة، بيئة منفصلة `data\webview2-render` بمعاملات تمنع إيقاف الرسم) بيفتح المستند من البوابة نفسها `GET /_mirror/render/doc/<id>` (لمرة واحدة؛ خطوط جوجل متبدّلة بـ`/vendor/fonts` ⇒ Cairo/Tajawal أوفلاين) ⇒ PDF بـ`Page.printToPDF` (`preferCSSPageSize` ⇒ `@page` بتاعة القالب، A4 وهوامشه؛ احتياطاً `PrintToPdfStreamAsync` A4) · PNG بـ`Page.captureScreenshot` على كامل الصفحة بعرض ومقياس زي محوّل السحابة (900×3 افتراضياً؛ صور الواجهة 1100×3.49 و960×3). `IMirrorHost.CanRender/RenderAsync` بينفّذهم `MainForm`؛ `Mirror.Host` (لينكس) من غير مضيف ⇒ 503 «غير متاح خارج ويندوز».
- **الطابور (`Mirror.Core/Render.cs`):** وظيفة واحدة في الوقت (`SemaphoreSlim`) · مهلة `renderTimeoutSec` (60) · فحص بداية الملف (`%PDF-`/PNG) والحجم · عدّادات في `/_mirror/status` → `render` · سطر في `mirror.log` لكل تحويل.
- **البوابة:** نفس نداء الواجهة `POST /functions/v1/gas {fn: htmlToPdfText|glStmtPdf|accStatementPdf|flightCmpPdf|generateHousingPdf, args:[html, name]}` (برمز مستخدم) بيتجاوب عليه محلياً **بنفس شكل رد السحابة** `{ok, d:{success, pdfBase64, fileName, local:true}}` في كل حالات الاتصال؛ تعذّر ⇒ متصل: تمرير للسحابة زي الأول · أوفلاين: 503 «تعذّر التحويل محلياً» (الواجهة بترجع لـPDF صور الصفحات). الصورة: `POST /_mirror/render {as:'png', html, name, width, scale}` ⇒ `{ok, b64, ct, name}` (شكل `renderDoc`).
- **الواجهة:** الحقنة بتضيف `window.__MIRROR_RENDER__=true` لما المحرك موجود ⇒ `local.js` **ما بيحطش** `pdf_local_on` (فـ`pdfText_`/`pdfLocalTry_` بيروحوا لنداء gas المعتاد ⇒ البوابة) وبيعرّف `__MIRR_PNG__`/`__MIRR_PNG_FILES__`؛ في `index_web.html` سطر واحد في `hbnImg4k_` وفي `_exportFullHtmlAsImage_` بينادوهم لو موجودين (تعذّر ⇒ html2canvas بـ`noLocal`). الإيقاف: `localStorage.v960_off_lrender='1'` أو `localRender:false` في `mirror.json`.
- **الاختبار:** `RenderTests.cs` (8: شكل الرد، المستند لمرة واحدة بخطوط محلية، PNG، وظيفة واحدة في الوقت، المهلة ⇒ السحابة/رسالة، ملف بايظ، من غير مضيف 503، الدوال المساعدة) · `node tools/lrender960_smoke.cjs` (14، بوابة وسحابة وهميتين: خارج النسخة زي ما هو · داخلها محلي ولا بايت للسحابة · المفتاح · التعذّر ⇒ المسار القديم · لينكس) · على ويندوز `e2e_app.cjs` ⇒ `smoke.cjs SMOKE_LRENDER=1` (ملفات حقيقية `%PDF-`/PNG > 10 KB وإحنا متصلين، `/_seen` للسحابة الوهمية من غير `/functions/v1/gas`، وسطور «التحويل المحلي: pdf ✓ / png ✓» في السجل).

## خدمة التحويل للسحابة (0.3.8 · ملف 853 · V4.961)
- **الفكرة:** بديل Apps Script `?conv=1` لنسخة السحابة **من غير أي ارتباط خارجي** (قرار المالك 25/12: لا GitHub ولا خدمة عرض): دالة gas بتحطّ المستند في `render_jobs` (853) وتستنى؛ **الجهاز** (لما المدير يفتح `cloudRender` من الإعدادات ← نسخة الجهاز، افتراضي مقفول) هو العامل الوحيد: `render_take(pc:<الجهاز>, 1)` كل 5 ث بتوكن mirror بتاع المزامنة ⇒ `LocalRender.RenderAsync` (مهلة ≤ 45 ث) بنفس عرض/مقياس السحابة من `opts` ⇒ PUT الملف لرابط الرفع الموقّع `opts.up` — لازم على مضيف السحابة ومسار `/storage/v1/object/upload/sign/render-tmp/render/<id>.<ext>` (من غير أي مفتاح للمخزن على الجهاز) ⇒ `render_done(…, p_worker)`. مفيش جهاز نبض خلال 45 ث ⇒ دالة gas بتمشي المسار القديم فوراً.
- **الشروط (`RenderWorker.Ready`):** `cloudRender` + محرك متاح (ويندوز + WebView2 + `localRender`) + `net = ok` + مستخدم مزامنة + مش في تراجع (`{off:true}` ⇒ 3 دقايق · فشل الدخول ⇒ 12 دقيقة). المحرك مشغول بتحويل تفاعلي ⇒ ما ياخدش وظيفة. `/_mirror/status.render.cloud` = `{on, active, why, worker, taken, done, failed, rejected, polls, lastMs, lastErr, lastAt, lastPoll, until}` وبيظهر جنب العلامة في التبويب.
- **السجل:** «تحويل للسحابة: pdf ✓ 2300ms (1a2b3c4d · 230KB)» — من غير HTML ولا اسم الملف. الخصوصية: المستند في ذاكرة البرنامج وقت التحويل بس.
- **الاختبار:** `RenderWorkerTests.cs` (7: take⇒render⇒PUT⇒done بالشكل الصح وبـp_worker · تعذّر التحويل/الرفع ⇒ done ok=false بسبب · رابط رفع على مضيف/مخزن/وظيفة تانية ⇒ ولا بايت · فشل الدخول/403 ⇒ مرة واحدة لكل نافذة تراجع و`{off:true}` ⇒ تراجع · رد done `{ok:false}` ⇒ rejected والمحرك المشغول ⇒ ما ياخدش · الشروط والاسم · بوابة كاملة: مقفول ⇒ ولا نداء، الإعداد من `/_mirror/admin/settings` بيفتحه ويقفله).

## عامل العمليات (0.3.9 · ملف 858 · V4.963 — مقفول افتراضياً)
- **الفكرة:** الجهاز الدائم ينفّذ مهام GitHub Actions (مزامنة الأرصدة · التحويلات · الإقرار الضريبي · الاستكشاف) **محلياً** بنفس `tools/bm` و`tools/vat` (بيتنسخوا في `<app>\tools`) عن طريق `tools/opsw/runner.mjs` على Node محمول + Playwright + Chromium headless shell (`OpsRuntime` — «تنزيل بيئة التشغيل» من `tools/opsw/runtime.json`: Node 22.24.0 بـSHA-256 الرسمية + `tools/opsw/pw/package-lock.json` بالـintegrity + المتصفح من CDN بلاي رايت؛ ≈ 140 ميجا تنزيل / ≈ 380 ميجا على القرص). قرار المالك 26/12.
- **التوجيه (858):** دالة الحافة `bm` بتنادي `ops_enqueue` قبل `dispatchWf` — `{id}` (جهاز حي ≤ 60 ث + النوع ضمن `kinds` + `env.ready` + `p2.ops_device = true` صريحة) ⇒ المهمة في `ops_jobs` و`bm_job_dispatched(p_ref='pc:…')` · `{skip}/{off}`/خطأ ⇒ GitHub زي النهاردة.
- **الدورة (`OpsWorker`):** `Ready` = `opsWorker` + أنواع + مفتاح الخدمة + بيئة جاهزة + قفل `data/ops.lock` (نسخة واحدة) + `net = ok` + مش في الطوارئ + مستخدم مزامنة + مش في تراجع ⇒ `ops_take(p_worker, p_kinds, p_env)` كل 10 ث بتوكن mirror ⇒ `runner.mjs` كعملية ابن (ميزانية 80 د للأرصدة / 20 د للباقي، قتل شجرة العمليات) + `ops_beat` كل 20 ث ⇒ `ops_done(…, p_worker)`. `{off}` ⇒ 3 دقايق · auth ⇒ 12 دقيقة.
- **الأمان:** كل نوع مقفول افتراضياً؛ **التحويل** لازم يتفتح صراحة (تأكيد في الواجهة) ومن غيره `OPSW_ALLOW_TRANSFER=0` ⇒ المشغّل بيجبر `BM_TF_DRYRUN=1` من غير `BM_TF_SUBMIT`؛ نموذج OTP/التأكيد زي ما هو. السكربت لو وقع قبل ما يكتب نتيجته ⇒ `bm_job_finish/vat_job_done (crash)` (زي خطوة Mark job failed) وفي القاعدة عامل مات ⇒ `worker lost` · منتظرة > 15 د ⇒ `not taken` (ops_take ما بياخدش الأقدم من 15 د) · البرنامج اتعاد وهي شغالة ⇒ `worker restarted` — وكلها بتقفل الأصلية crash. السجل الحلقي (200 سطر) + آخر 20 مهمة محجوبين (مفتاح الخدمة/كلمة السر/JWT/hex64).
- **⚠ سياسة جديدة:** `ops_secrets.dat` (DPAPI · write-only · آخر 4 حروف) بيشيل **مفتاح الخدمة** لأن سكربتات البنوك/الضرائب محتاجاه زي الـworkflows — ده استثناء من قاعدة «مفيش service_role على الجهاز» تحت، ومحصور في العامل (الإعدادات العامة لسه بترفضه). من غيره العامل مش بيشتغل (`why=no-key`).
- **النسخة المشفّرة (`OpsBackup`):** آخر `smp_*.dump` ⇒ `data/opsbak/smpb_YYYY-MM-DD.smpb` (PBKDF2-SHA256 200k + AES-256-GCM، AAD `SMPB1`) + تدوير 14 يومية + 8 أسبوعية + نسخة لفولدر اختياري (Google Drive). فك: `tools/opsw/backup_decrypt.mjs` (اتأكد من التطابق في xunit).
- **الجسر (`OpsBridge`، اختياري):** تثبيت/إزالة GitHub self-hosted runner كخدمة ويندوز على `OpsBridgeRepo` (`config.cmd --unattended --runasservice --labels smm-device`) — الإصدار + SHA-256 من صفحة الإصدارات (المدير بيكتبهم)، التوكن مرة واحدة ومش بيتخزن.
- **المسارات:** `/_mirror/admin/ops/{state,settings,secrets,runtime/install,run,backup/now,bridge/install,bridge/remove}` (مدير + CSRF). الواجهة: قسم «⚙️ عامل العمليات» في بطاقة «🖥️ نسخة الجهاز» (`opsw*_` في index_web.html، إيقاف `localStorage.v963_off_opsw`).
- **الاختبار:** `OpsTests.cs` (14: الشروط بالترتيب · take⇒run⇒beat⇒done · فشل/رفض من غير أسرار · نوع مش مفتوح ⇒ رفض · off/auth ⇒ تراجع · بيئة المشغّل · الأسرار · التشفير/التدوير/التشغيل · بيئة التشغيل بالبصمات · الجسر · selftest · دخان لينكس بـnode الحقيقي) + `AdminTests.OpsRoutes…` · `tools/opsw/runner_test.mjs` (مشغّل على البنك الوهمي: استكشاف كامل، crash ⇒ finish، حلقة 12/10، تحويل جاف إجباري) · `tools/ops858_pg/run.sh` (36 ✔ ×2).

## موقع الضرائب من الجهاز (0.4.9 · ملف 942)
- `EtaRelay.cs`: الجهاز المنفّذ بياخد طلبات HTTP لـ`*.eta.gov.eg` من `eta_rel` ويبعتها ويرجّع الرد لدالة `einv` (`supabase/functions/einv/relay.ts`)؛ المنطق كله لسه في الدالة. إيقاف: `p2.eta_relay=false` أو `EtaRelay=false` في `mirror.json`. الاختبار: `EtaRelayTests.cs` + `tools/etarel/test.mjs`.

## البناء من الريبو العام
`docs/MIRROR_BUILD_PUBLIC.md` + `tools/pub/mirror_build_copy.sh`. دورة الرفع: `tools/offw_pg/cycle.sh`.

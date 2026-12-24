# المزامنة التزايدية
الكود في `app/src/Mirror.Core/DeltaSync.cs` — شكل `bak.delta(day)` (ملف 374) وخطوات التطبيق موثّقة في أول الملف. الاختبارات: `app/tests/Mirror.Tests/CoreTests.cs` (`DeltaSyncDbTests`) على Postgres حقيقي بحمولة اصطناعية بنفس الشكل.
مصادر `IDeltaSource`: `FileDeltaSource` (ملفات JSON للاختبار) و`CloudDeltaSource` (`app/src/Mirror.Core/CloudSource.cs` — PostgREST `/rest/v1/rpc/mirror_pull|mirror_seed|mirror_seed_tables|mirror_hot|mirror_schema` بتوكن دور `mirror` من `mirror_login`، ملف 773). التشغيل الكامل (مخطط ⇒ بذرة ⇒ أيام ⇒ ساخن) في `CloudSync.cs`؛ الاختبارات بخادم HTTP وهمي في `tests/Mirror.Tests/CloudTests.cs`.


التطابق التلقائي (المعلم 3) في `app/src/Mirror.Core/AutoUpdate.cs`: الواجهة من دالة `app` عند تغيّر `app?v=1`، وتطابق مخطط القاعدة من كتالوج السحابة (`SchemaSync` — إضافة/تحديث بس، بدون حذف) بعد المزامنة الليلية؛ `sql\` وضع يدوي اختياري عبر `DbInit.ApplyNewAsync`؛ الاختبارات في `tests/Mirror.Tests/UpdateTests.cs`.

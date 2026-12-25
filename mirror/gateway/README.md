# البوابة المحلية
(0.3.6) مسارات الإدارة `/_mirror/admin/*` في `app/src/Mirror.Core/Admin.cs` (للمدير بس — التفاصيل في `../README.md`). الكود في `app/src/Mirror.Core/Gateway.cs` (Kestrel جوه نفس العملية). المسارات والحقنة وتبديل الـCDN موثّقين في أول الملف وفي `../README.md`.
ملف إعداد PostgREST بيتولّد وقت التشغيل من `Services.cs` (`PostgrestService.Conf`): `db-anon-role=anon`، `db-schemas=public`، `db-extra-search-path=public, extensions`، `jwt-secret=<سر محلي>`.

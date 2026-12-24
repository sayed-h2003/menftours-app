# البوابة المحلية
الكود في `app/src/Mirror.Core/Gateway.cs` (Kestrel جوه نفس العملية). المسارات والحقنة وتبديل الـCDN موثّقين في أول الملف وفي `../README.md`.
ملف إعداد PostgREST بيتولّد وقت التشغيل من `Services.cs` (`PostgrestService.Conf`): `db-anon-role=anon`، `db-schemas=public`، `db-extra-search-path=public, extensions`، `jwt-secret=<سر محلي>`.

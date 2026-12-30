# خادم التحديث التجريبي: لو الملف slow موجود التنزيل بيتأخر 12 ث (زي النت الحقيقي) علشان اللمس يسبق انتهاءه
import http.server, os, time


class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(s):
        if s.path.endswith('.apk') and os.path.exists('slow'):
            time.sleep(12)
        super().do_GET()


http.server.ThreadingHTTPServer(('', 8099), H).serve_forever()

// (V4.962) Deno بيشيل setter الـ__proto__ من Object.prototype — وحزمة @pdf-lib/fontkit (Babel _inheritsLoose) بتعمل
//   subClass.__proto__ = superClass وقت تحميل الوحدة ⇒ مشكّل العربية ArabicShaper ما بيرثش plan() ⇒ «this.shaper.plan is not a function».
//   الحل مقيَّد النطاق: نثبّت accessor مؤقت (configurable) بـ setPrototypeOf قبل استيراد fontkit (ترتيب الاستيراد في deps.mjs)، وبعد ما
//   fontkit يتحمّل deps.mjs بينادي protoShimRestore() فيرجع الوصف الأصلي (أو الحذف) ⇒ ما نسيبش ناقل تلوّث prototype مفتوح للعزلة كلها.
//   كل استدعاءات _inheritsLoose في fontkit على مستوى الوحدة (مش وقت التشكيل) — الاختبار tools/pdfgen962_test.mjs بيتأكد إن التشكيل شغّال بعد الإزالة.
const probe = {}; probe.__proto__ = { __pdfgenProbe: 1 };
const ORIG = Object.getOwnPropertyDescriptor(Object.prototype, '__proto__'); let installed = false;
if (probe.__pdfgenProbe !== 1) {
  try { Object.defineProperty(Object.prototype, '__proto__', { configurable: true, enumerable: false, get() { return Object.getPrototypeOf(this); }, set(p) { if (p === null || typeof p === 'object' || typeof p === 'function') Object.setPrototypeOf(this, p); } }); installed = true; } catch { /* يبقى كما هو ⇒ fontkit هيفشل وتسقط الدالة للمسار القديم */ }
}
export const PROTO_OK = (() => { const t = {}; t.__proto__ = { ok: 1 }; return t.ok === 1; })();
/** يرجّع Object.prototype.__proto__ لحالته قبل الشيم (يُنادى بعد تحميل fontkit) */
export function protoShimRestore() {
  if (!installed) return false; installed = false;
  try { if (ORIG) Object.defineProperty(Object.prototype, '__proto__', ORIG); else delete Object.prototype.__proto__; } catch { /* تجاهل */ }
  return true;
}
export const PROTO_SHIM_INSTALLED = () => installed;

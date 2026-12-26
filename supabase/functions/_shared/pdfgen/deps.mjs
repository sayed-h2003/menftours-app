// (V4.962) تبعيات مولّد PDF بالكود — مثبّتة بالإصدار. في Node (الاختبارات) يحوّل tools/pdfgen962_test.mjs بادئة npm: لمسار node_modules.
import { protoShimRestore } from './proto_shim.mjs';   // لازم قبل fontkit (انظر الملف)
export { PROTO_OK } from './proto_shim.mjs';
export { PDFDocument, PDFHexString, PDFName, beginText, endText, setFontAndSize, setTextMatrix, showText, setFillingRgbColor, rgb } from 'npm:pdf-lib@1.17.1';
export { default as fontkit } from 'npm:@pdf-lib/fontkit@1.1.1';
export { deflateSync } from 'node:zlib';
export { Buffer } from 'node:buffer';
// fontkit اتحمّل (الاستيرادات الثابتة بتتنفّذ قبل جسم الوحدة) ⇒ نشيل الشيم فوراً
export const PROTO_SHIM_REMOVED = protoShimRestore();

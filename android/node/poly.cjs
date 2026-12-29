// (phone) Node بتاع الموبايل من غير ICU ⇒ بنكمّل اللي السكربتات بتستخدمه بس: تاريخ القاهرة (en-CA) · أرقام en-US · normalize. (\p{…} بتتحوّل وقت التجميع في pack.sh)
//  SMP_CAI_OFF = فرق توقيت القاهرة بالدقايق من نظام أندرويد نفسه (شامل الصيفي). أي استخدام تاني ⇒ خطأ صريح بدل نتيجة غلط.
'use strict';
const need = process.env.SMP_POLY === '1' || typeof Intl === 'undefined';
if (need) {
  const unorm = require('unorm');
  Object.defineProperty(String.prototype, 'normalize', { configurable: true, writable: true, value: function normalize(f = 'NFC') { const k = String(f).toLowerCase(); if (!/^nfk?[cd]$/.test(k)) throw new RangeError('normalize form'); return unorm[k](String(this)); } });
  const num0 = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function toLocaleString(l, o = {}) {
    if (l !== 'en-US') { if (l === undefined) return num0.call(this); throw new Error('locale ' + l); }
    const v = Number(this); if (!Number.isFinite(v) || Math.abs(v) >= 1e15) throw new RangeError('number');
    const mn = o.minimumFractionDigits ?? 0, mx = o.maximumFractionDigits ?? Math.max(3, mn);
    let [i, f = ''] = round(Math.abs(v), mx).split('.'); while (f.length > mn && f.endsWith('0')) f = f.slice(0, -1);
    const s = i.replace(/\B(?=(\d{3})+$)/g, ',') + (f ? '.' + f : ''); return (v < 0 || Object.is(v, -0) ? '-' : '') + s;
  };
  // تقريب عشري زي ICU (half-expand على أقصر تمثيل عشري للرقم)
  function round(a, d) {
    let s = String(a); if (/e/.test(s)) s = a.toFixed(20); let [i, f = ''] = s.split('.'); if (f.length <= d) return i + (d ? '.' + f.padEnd(d, '0') : '');
    let n = BigInt(i + f.slice(0, d)); if (f[d] >= '5') n += 1n; const t = n.toString().padStart(d + 1, '0'); return d ? t.slice(0, -d) + '.' + t.slice(-d) : t;
  }
  const off = Number(process.env.SMP_CAI_OFF), CAI = Number.isFinite(off) && process.env.SMP_CAI_OFF !== undefined && off >= 120 && off <= 180 ? off : null;
  class DateTimeFormat {
    constructor(l, o = {}) { if (l !== 'en-CA' || o.timeZone !== 'Africa/Cairo' || o.year !== 'numeric' || o.month !== '2-digit' || o.day !== '2-digit' || Object.keys(o).length !== 4) throw new Error('DateTimeFormat'); if (CAI === null) throw new Error('cairo-offset'); }
    format(d = new Date()) { return new Date(+d + CAI * 60e3).toISOString().slice(0, 10); }
  }
  globalThis.Intl = { DateTimeFormat };
}
// أندرويد مفيهوش /tmp، وnode بيتجاهل TMPDIR/HOME جوه عملية تطبيق (بيئة «آمنة») ⇒ المجلد المؤقت الخاص بالتطبيق
{ const os = require('os'), t = process.env.TMPDIR, h = process.env.HOME; if (t) os.tmpdir = () => t; if (h) os.homedir = () => h; require('module').syncBuiltinESMExports(); }

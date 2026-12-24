// V4.470: بدائل node:buffer / node:crypto / node:zlib لتشغيل runtime.mjs داخل المتصفح (تشغيل القراءات محلياً بلا Edge).
// يُلصق قبل نص runtime.mjs (بعد حذف import/export) بواسطة tools/build_gas_bundle.mjs.
var __PLAT = { unsup: '' };
function __b64e(u8) { var s = ''; for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
class Buffer extends Uint8Array {
  static from(x, enc) {
    if (typeof x === 'string') {
      if (enc === 'base64' || enc === 'base64url') {
        var s = x.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, ''); while (s.length % 4) s += '=';
        var b = atob(s), o = new Buffer(b.length); for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o;
      }
      var u = new TextEncoder().encode(x), o2 = new Buffer(u.length); o2.set(u); return o2;
    }
    var a = Array.from(x || []), o3 = new Buffer(a.length); for (var j = 0; j < a.length; j++) o3[j] = a[j] & 255; return o3;
  }
  toString(enc) {
    if (enc === 'base64') return __b64e(this);
    if (enc === 'base64url') return __b64e(this).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return new TextDecoder().decode(this);
  }
}
function __rotl(x, n) { return (x << n) | (x >>> (32 - n)); }
function __md5(m) {
  var K = [], S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  for (var i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  var l = m.length, n = ((l + 8) >>> 6) + 1, w = new Uint32Array(n * 16);
  for (i = 0; i < l; i++) w[i >> 2] |= m[i] << ((i % 4) * 8);
  w[l >> 2] |= 0x80 << ((l % 4) * 8); w[n * 16 - 2] = (l * 8) >>> 0; w[n * 16 - 1] = Math.floor(l / 536870912) >>> 0;
  var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (var c = 0; c < n; c++) {
    var A = a0, B = b0, C = c0, D = d0;
    for (i = 0; i < 64; i++) {
      var F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      var t = D; D = C; C = B; B = (B + __rotl((A + F + K[i] + w[c * 16 + g]) | 0, S[i])) | 0; A = t;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  var out = new Buffer(16);[a0, b0, c0, d0].forEach(function (v, k) { for (var q = 0; q < 4; q++) out[k * 4 + q] = (v >>> (q * 8)) & 255; });
  return out;
}
function __shaPad(m) { var l = m.length, n = ((l + 8) >>> 6) + 1, w = new Uint32Array(n * 16); for (var i = 0; i < l; i++) w[i >> 2] |= m[i] << (24 - (i % 4) * 8); w[l >> 2] |= 0x80 << (24 - (l % 4) * 8); w[n * 16 - 1] = (l * 8) >>> 0; w[n * 16 - 2] = Math.floor(l / 536870912) >>> 0; return w; }
function __be(hs) { var out = new Buffer(hs.length * 4); hs.forEach(function (v, k) { for (var q = 0; q < 4; q++) out[k * 4 + q] = (v >>> (24 - q * 8)) & 255; }); return out; }
function __sha1(m) {
  var w = __shaPad(m), h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0], x = new Int32Array(80);
  for (var c = 0; c < w.length; c += 16) {
    for (var i = 0; i < 80; i++) x[i] = i < 16 ? w[c + i] : __rotl(x[i - 3] ^ x[i - 8] ^ x[i - 14] ^ x[i - 16], 1);
    var a = h[0], b = h[1], cc = h[2], d = h[3], e = h[4];
    for (i = 0; i < 80; i++) {
      var f = i < 20 ? (b & cc) | (~b & d) : i < 40 ? b ^ cc ^ d : i < 60 ? (b & cc) | (b & d) | (cc & d) : b ^ cc ^ d;
      var k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      var t = (__rotl(a, 5) + f + e + k + x[i]) | 0; e = d; d = cc; cc = __rotl(b, 30); b = a; a = t;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + cc) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0;
  }
  return __be(h);
}
var __K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
function __sha256(m) {
  var w = __shaPad(m), h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], x = new Int32Array(64);
  var R = function (v, n) { return (v >>> n) | (v << (32 - n)); };
  for (var c = 0; c < w.length; c += 16) {
    for (var i = 0; i < 64; i++) {
      if (i < 16) x[i] = w[c + i];
      else { var s0 = R(x[i - 15], 7) ^ R(x[i - 15], 18) ^ (x[i - 15] >>> 3), s1 = R(x[i - 2], 17) ^ R(x[i - 2], 19) ^ (x[i - 2] >>> 10); x[i] = (x[i - 16] + s0 + x[i - 7] + s1) | 0; }
    }
    var a = h[0], b = h[1], cc = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (i = 0; i < 64; i++) {
      var t1 = (hh + (R(e, 6) ^ R(e, 11) ^ R(e, 25)) + ((e & f) ^ (~e & g)) + __K256[i] + x[i]) | 0, t2 = ((R(a, 2) ^ R(a, 13) ^ R(a, 22)) + ((a & b) ^ (a & cc) ^ (b & cc))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = cc; cc = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + cc) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
  }
  return __be(h);
}
function createHash(alg) {
  var parts = [];
  return {
    update: function (b) { parts.push(typeof b === 'string' ? Buffer.from(b, 'utf8') : b); return this; },
    digest: function () {
      var n = 0; parts.forEach(function (p) { n += p.length; }); var m = new Uint8Array(n), o = 0; parts.forEach(function (p) { m.set(p, o); o += p.length; });
      if (alg === 'md5') return __md5(m); if (alg === 'sha1') return __sha1(m); if (alg === 'sha256') return __sha256(m);
      __PLAT.unsup = __PLAT.unsup || 'hash ' + alg; throw new Error('GAS_EDGE_UNSUPPORTED: hash ' + alg);
    },
  };
}
// (V4.487→488) gzip/gunzip بالمتصفح (كان غيابهما يُسقط دوال كثيرة لـApps Script: «GAS_EDGE_UNSUPPORTED: gzip»).
// gunzip: فك DEFLATE كامل (stored/fixed/dynamic). gzip: كتل «مخزّنة» بلا ضغط (صالحة قياسياً — الناتج يبقى بذاكرة المتصفح فقط).
var __CRCT = null;
function __crc32(u8) {
  if (!__CRCT) { __CRCT = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); __CRCT[n] = c >>> 0; } }
  var crc = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) crc = __CRCT[(crc ^ u8[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function __huff(lens) {   // جدول هوفمان قانوني: counts + symbols
  var cnt = new Uint16Array(16), off = new Uint16Array(16), sym = new Uint16Array(lens.length), i;
  for (i = 0; i < lens.length; i++) cnt[lens[i]]++;
  cnt[0] = 0;
  for (i = 1; i < 16; i++) off[i] = off[i - 1] + cnt[i - 1];
  for (i = 0; i < lens.length; i++) if (lens[i]) sym[off[lens[i]]++] = i;
  return { cnt: cnt, sym: sym };
}
function __inflate(src) {
  var pos = 0, bit = 0, buf = 0, out = new Uint8Array(Math.max(1024, src.length * 4)), op = 0;
  function need(n) { if (op + n > out.length) { var nb = new Uint8Array(Math.max(out.length * 2, op + n)); nb.set(out.subarray(0, op)); out = nb; } }
  function bits(n) { var v = 0, got = 0; while (got < n) { if (!bit) { if (pos >= src.length) throw new Error('gunzip: truncated'); buf = src[pos++]; bit = 8; } var t = Math.min(bit, n - got); v |= (buf & ((1 << t) - 1)) << got; buf >>>= t; bit -= t; got += t; } return v; }
  function dec(h) { var code = 0, first = 0, idx = 0; for (var len = 1; len < 16; len++) { code |= bits(1); var c = h.cnt[len]; if (code - c < first) return h.sym[idx + (code - first)]; idx += c; first += c; first <<= 1; code <<= 1; } throw new Error('gunzip: bad code'); }
  var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var CL = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15], fl = null, fd = null, last, i;
  do {
    last = bits(1); var type = bits(2);
    if (type === 0) {
      bit = 0; var len = src[pos] | (src[pos + 1] << 8); pos += 4;
      if (pos + len > src.length) throw new Error('gunzip: truncated');
      need(len); out.set(src.subarray(pos, pos + len), op); op += len; pos += len;
    } else if (type === 1 || type === 2) {
      var hl, hd;
      if (type === 1) {
        if (!fl) { var l = new Uint8Array(288); for (i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8; fl = __huff(l); var d = new Uint8Array(30); d.fill(5); fd = __huff(d); }
        hl = fl; hd = fd;
      } else {
        var nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Uint8Array(19), ls = new Uint8Array(nl + nd);
        for (i = 0; i < nc; i++) cl[CL[i]] = bits(3);
        var hc = __huff(cl);
        for (i = 0; i < nl + nd;) {
          var sy = dec(hc);
          if (sy < 16) ls[i++] = sy;
          else { var rp = 0, pv = 0; if (sy === 16) { if (!i) throw new Error('gunzip: bad rep'); pv = ls[i - 1]; rp = 3 + bits(2); } else if (sy === 17) rp = 3 + bits(3); else rp = 11 + bits(7); if (i + rp > nl + nd) throw new Error('gunzip: bad len'); while (rp--) ls[i++] = pv; }
        }
        hl = __huff(ls.subarray(0, nl)); hd = __huff(ls.subarray(nl));
      }
      for (;;) {
        var s2 = dec(hl);
        if (s2 < 256) { need(1); out[op++] = s2; }
        else if (s2 === 256) break;
        else {
          s2 -= 257; if (s2 > 28) throw new Error('gunzip: bad sym');
          var ln = LB[s2] + bits(LE[s2]), ds = dec(hd); if (ds > 29) throw new Error('gunzip: bad dist');
          var dist = DB[ds] + bits(DE[ds]); if (dist > op) throw new Error('gunzip: bad dist');
          need(ln); for (i = 0; i < ln; i++, op++) out[op] = out[op - dist];
        }
      }
    } else throw new Error('gunzip: bad block');
  } while (!last);
  return out.subarray(0, op);
}
function gunzipSync(b) {
  var u = b instanceof Uint8Array ? b : Buffer.from(b);
  if (u.length < 18 || u[0] !== 0x1f || u[1] !== 0x8b || u[2] !== 8) throw new Error('gunzip: not gzip');
  var flg = u[3], p = 10;
  if (flg & 4) p += 2 + (u[p] | (u[p + 1] << 8));
  if (flg & 8) { while (u[p++]); }
  if (flg & 16) { while (u[p++]); }
  if (flg & 2) p += 2;
  var raw = __inflate(u.subarray(p, u.length - 8)), o = new Buffer(raw.length); o.set(raw); return o;
}
function gzipSync(b) {
  var u = typeof b === 'string' ? Buffer.from(b, 'utf8') : (b instanceof Uint8Array ? b : Buffer.from(b));
  var nb = Math.max(1, Math.ceil(u.length / 65535)), o = new Buffer(10 + u.length + nb * 5 + 8), p = 0, i, off = 0;
  [0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3].forEach(function (x) { o[p++] = x; });
  for (i = 0; i < nb; i++) { var n = Math.min(65535, u.length - off); o[p++] = i === nb - 1 ? 1 : 0; o[p++] = n & 255; o[p++] = n >>> 8; o[p++] = (~n) & 255; o[p++] = ((~n) >>> 8) & 255; o.set(u.subarray(off, off + n), p); p += n; off += n; }
  var c = __crc32(u), L = u.length >>> 0;
  [c, L].forEach(function (v) { for (var q = 0; q < 4; q++) o[p++] = (v >>> (q * 8)) & 255; });
  return o;
}

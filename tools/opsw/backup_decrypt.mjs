#!/usr/bin/env node
// (opsw963 · V4.963) فكّ النسخة المشفّرة .smpb اللي «عامل العمليات» بيعملها على جهاز الويندوز (Mirror.Core/Ops.cs · OpsBackup):
//   الصيغة: "SMPB1" · salt(16) · nonce(12) · iterations(int32 LE) · ciphertext · tag(16) — PBKDF2-SHA256 ⇒ مفتاح 32 بايت ⇒ AES-256-GCM (AAD = "SMPB1").
//   الاستخدام: node tools/opsw/backup_decrypt.mjs <file.smpb> [out.dump]        كلمة السر من SMPB_PASS أو من stdin (ما بتتكتبش في الأمر)
//              node tools/opsw/backup_decrypt.mjs --selftest                      تشفير/فك محلي بنفس الصيغة
//   الناتج ملف pg_dump (smp_*.dump) ⇒ يتسترجع من شاشة النسخ في البرنامج أو pg_restore.
import fs from 'node:fs';
import crypto from 'node:crypto';
import readline from 'node:readline';

const MAGIC = Buffer.from('SMPB1', 'ascii');
export function decrypt(buf, pass) {
  if (buf.length < 5 + 16 + 12 + 4 + 16 || !buf.subarray(0, 5).equals(MAGIC)) throw new Error('مش ملف .smpb');
  const salt = buf.subarray(5, 21), nonce = buf.subarray(21, 33), iter = buf.readInt32LE(33), ct = buf.subarray(37, buf.length - 16), tag = buf.subarray(buf.length - 16);
  const key = crypto.pbkdf2Sync(Buffer.from(pass, 'utf8'), salt, iter, 32, 'sha256');
  const d = crypto.createDecipheriv('aes-256-gcm', key, nonce); d.setAAD(MAGIC); d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}
export function encrypt(plain, pass, iter = 200000) {
  const salt = crypto.randomBytes(16), nonce = crypto.randomBytes(12); const key = crypto.pbkdf2Sync(Buffer.from(pass, 'utf8'), salt, iter, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce); c.setAAD(MAGIC); const ct = Buffer.concat([c.update(plain), c.final()]);
  const ib = Buffer.alloc(4); ib.writeInt32LE(iter); return Buffer.concat([MAGIC, salt, nonce, ib, ct, c.getAuthTag()]);
}
async function readPass() {
  if (process.env.SMPB_PASS) return process.env.SMPB_PASS;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: !!process.stdin.isTTY });
  return new Promise((r) => rl.question('كلمة سر النسخة: ', (a) => { rl.close(); r(a.trim()); }));
}
const a = process.argv.slice(2);
if (a[0] === '--selftest') {
  const plain = crypto.randomBytes(5000); const enc = encrypt(plain, 'pass-word-1234', 1000);
  if (!decrypt(enc, 'pass-word-1234').equals(plain)) { console.error('✖ roundtrip'); process.exit(1); }
  let bad = false; try { decrypt(enc, 'pass-word-1235'); } catch { bad = true; } if (!bad) { console.error('✖ wrong pass accepted'); process.exit(1); }
  console.log('✔ smpb selftest'); process.exit(0);
}
if (!a[0]) { console.error('usage: node backup_decrypt.mjs <file.smpb> [out.dump]   (SMPB_PASS or stdin)'); process.exit(2); }
const pass = await readPass(); if (!pass) { console.error('كلمة السر مطلوبة'); process.exit(2); }
try {
  const out = decrypt(fs.readFileSync(a[0]), pass); const dst = a[1] || a[0].replace(/\.smpb$/i, '') + '.dump';
  fs.writeFileSync(dst, out); console.log(`✔ ${dst} (${(out.length / 1048576).toFixed(1)} MB)`);
} catch (e) { console.error('✖ ' + (e.message || e) + ' — كلمة السر غلط أو الملف بايظ'); process.exit(1); }

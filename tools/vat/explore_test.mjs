// (V4.962 · vat962) اختبار portal_explore.mjs ضد الموقع الوهمي (mock_site.mjs): دخول ⇒ خريطة الرئيسية والكروت والخدمات ⇒ خروج —
//  ومفيش أي كتابة وصلت السيرفر غير UnlockObjects، ومفيش قيم سرية في المخرجات ولا في explore.json. الاستخدام: PW_MODULE=<playwright>/index.js node tools/vat/explore_test.mjs
import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { startMock, SECRET } from './mock_site.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); let fails = 0, n = 0;
const ok = (c, l) => { n++; console.log((c ? '  ✔ ' : '  ✖ ') + l); if (!c) fails++; };
const m = await startMock({ mode: 'ok' });
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'explore-t-'));
const r = await new Promise((done) => { const p = spawn(process.execPath, [path.join(HERE, 'portal_explore.mjs')], { env: { ...process.env, VAT_DRY: '1', VAT_DRY_SITE: m.site, ETA_USER: SECRET.user, ETA_PASS: SECRET.pw, OUT_DIR: out, EXPLORE_PAYROLL: '0', EXPLORE_MINUTES: '3', EXPLORE_SHOTS: '1', EXPLORE_ROWS: process.env.EXPLORE_ROWS || '0' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('exit', (code) => done({ code, out: o })); });
await m.close();
if (process.env.VAT_DEBUG) console.log(r.out.slice(0, 6000));
const J = JSON.parse(fs.readFileSync(path.join(out, 'explore.json'), 'utf8')); const S = J.portals.site || {};
ok(r.code === 0, 'خرج 0 (code=' + r.code + ')');
ok(S.login && S.login.st === 'ok', 'الدخول ok ' + JSON.stringify(S.login));
ok(S.pages.length >= 2 && S.pages[0].tiles && S.pages[0].tiles.length >= 1, 'الرئيسية فيها كروت + صفحات اتزارت (' + S.pages.length + ')');
ok(S.pages.some((p) => p.via === 'tile' && /filing_obligations/.test(p.hash || '')), 'كارت الالتزامات اتفتح وسجّل hash');
ok(S.pages.some((p) => p.tables && p.tables.some((t) => t.cols.length)), 'أعمدة جدول اتسجلت');
ok(Object.keys(S.services).length >= 1 && Object.values(S.services).some((s) => s.sets && s.sets.length), 'كتالوج خدمة OData (EntitySets) ' + Object.keys(S.services).join(','));
ok(S.logout && S.logout.verified === 'yes' && m.st.logoff >= 1, 'الخروج اتأكد');
const VALUES = [SECRET.user, SECRET.pw, SECRET.saml, SECRET.sess, SECRET.acct, SECRET.rin, SECRET.signer, SECRET.cust, SECRET.custReg];
const txt = r.out + fs.readFileSync(path.join(out, 'explore.json'), 'utf8');
ok(!VALUES.some((v) => txt.includes(v)), 'مفيش قيم سرية في المخرجات ولا explore.json');
ok(m.st.violations.length === 0 && !m.st.writes.some((w) => w.ent && w.ent !== 'UnlockObjects'), 'مفيش كتابة وصلت السيرفر غير UnlockObjects ' + JSON.stringify(m.st.writes.map((w) => w.ent)));
ok(!m.st.ev.some((e) => /^(submit_click|att_click|save_click)/.test(e)), 'ولا زرار خطر اتداس (' + m.st.ev.filter((e) => /click/.test(e)).join(',') + ')');
ok(/\[explore-json\] /.test(r.out) && !/"user"|"pw"/.test(r.out), 'ملخص JSON في السجل');
ok(fs.existsSync(path.join(out, 'shots')) && fs.readdirSync(path.join(out, 'shots')).length >= 1, 'لقطات اتحفظت');
fs.rmSync(out, { recursive: true, force: true });
console.log(fails ? `FAIL ${fails}/${n}` : `ALL OK (${n})`); process.exit(fails ? 1 : 0);

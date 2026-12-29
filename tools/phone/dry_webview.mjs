// تشغيل اختبارات البنك الوهمي من خلال وصلة الموبايل على Chromium محلي بنفس قيود الـWebView (صفحة واحدة/سياق واحد/من غير تنزيلات ولا PDF).  node tools/phone/dry_webview.mjs <سكربت الاختبار>
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url), here = path.dirname(fileURLToPath(import.meta.url)), A = path.join(here, '../../android/node');
const PW = process.env.SMP_PW || '/opt/node-tools/node_modules/playwright-core', core = require(PW);
const port = 9300 + Math.floor(Math.random() * 600);
const br = await core.chromium.launchPersistentContext('', { headless: true, args: ['--remote-debugging-port=' + port] });
const key = 'k' + Math.random().toString(36).slice(2) + Date.now();
const rel = await require(path.join(A, 'relay.cjs')).start({ pw: PW, key, upstream: { port }, strict: true, log: (s) => console.log('relay ' + s) });
const no = await fetch(rel.url); console.log('relay without key:', no.status);
const p = spawn(process.execPath, process.argv.slice(2), { stdio: 'inherit', env: { ...process.env, SMP_PW: PW, SMP_CDP: rel.url, SMP_CDP_KEY: key, PW_MODULE: path.join(A, 'pw_webview.cjs') } });
p.on('exit', async (c) => { await br.close().catch(() => {}); process.exit(c ?? 1); });

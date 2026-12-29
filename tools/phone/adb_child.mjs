import { execFileSync, spawn } from 'node:child_process'; import { createInterface } from 'node:readline';
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8' }), port = new URL(process.env.SB_URL).port;
adb('reverse', 'tcp:' + port, 'tcp:' + port);
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(BM_|SB_|JOB_ID$|GITHUB_ACTIONS$)/.test(k)));
const job = { id: 1, kind: 'balance', url: process.env.SB_URL, key: 'x', test: { script: process.argv[2], env } };
for (let i = 0; i < 40; i++) { let up = ''; try { up = adb('shell', 'pidof', 'com.menftours.smartphone:bank'); } catch { /* مقفولة */ } if (!up.trim()) break; await new Promise((r) => setTimeout(r, 250)); }
const mark = 'm' + Date.now(); adb('shell', 'log', '-t', 'SMPHOST', mark);
const lc = spawn('adb', ['logcat', '-v', 'raw', '-s', 'SMPHOST', 'SMPhone', 'AndroidRuntime'], { stdio: ['ignore', 'pipe', 'inherit'] });
let on = false; const end = (c) => { lc.kill(); process.exit(c); }; setTimeout(() => { console.log('adb-child timeout'); end(3); }, 420e3);
createInterface({ input: lc.stdout }).on('line', (l) => { if (l === mark) { on = true; return; } if (!on) return; let o; try { o = JSON.parse(l); } catch { console.error('[app] ' + l); return; } if (o.ev === 'out') console.log(o.line); else if (o.ev === 'done') { if (o.err) console.error('[done] ' + o.err); end(o.rc ?? 1); } else if (o.ev === 'refused') { console.error(l); end(4); } else if (o.ev === 'log') console.error('[host] ' + o.line); });
adb('shell', 'am', 'start', '-n', 'com.menftours.smartphone/.TestActivity', '--es', 'job', Buffer.from(JSON.stringify(job)).toString('base64'));

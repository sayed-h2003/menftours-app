// (840 · bnk955) بنك + قاعدة وهميين لشاشتي tf_aux.mjs: «إضافة مستفيد» و«بين حسابات الشركة».
// ⚠️ شكل الشاشتين هنا **افتراض** (المسارات وأسماء الحقول من ENDPOINTS.md، لكن العناصر لسه ما اتسجّلتش) — النجاح هنا بيثبت المنطق والحراسة، مش إن المحددات صح على موقع البنك.
//  sc: { mode:'add'|'own', kind, dry, submitOn, otp, ui:{ lab, rv, noBank, noForm, noAcct, double, tamper, http, ownOtp, ownLate, otpUrl, name, valBad, notype }, linked, goErr, cancel, takeRefuse }
import http from 'node:http';
import { TSECRET as T } from './mock_bank.mjs';

export const O = { from: '1002003000114005', to: '1002003000226118', other: '1002003000339224', amount: 2750.5, reason: 'تغذية حساب سرية', cust: 'NEW HOLDER SECRET CO', ref: 'BNFREF-55443322', oref: 'OWNREF-11223344' };
const APP = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="app"></div><script>
const S = window.__ui, H = (id) => document.getElementById(id), tok = () => sessionStorage.getItem('t');
const req = (m, p, b, h) => fetch(p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok(), ...(h || {}) }, body: b ? JSON.stringify(b) : undefined }).then(async (r) => ({ s: r.status, j: await r.json().catch(() => ({})) }));
const api = (m, p, b) => req(m, p, b).then((x) => x.j).catch(() => ({})), trace = (k) => fetch('/trace/' + k).catch(() => {});
function go(p) { history.pushState({}, '', p); render(); }
const otpBox = (R, btn, send) => { R.innerHTML = '<div role="form"><h3>أدخل رمز التحقق</h3>' + [0, 1, 2, 3, 4, 5].map((i) => '<input id="bm-otp-input-' + i + '" type="text" maxlength="1" style="width:24px">').join('') + ' <button id="bm-otp-primary-btn" type="button" disabled>' + btn + '</button><div id="rmsg"></div></div>';
  const bx = [0, 1, 2, 3, 4, 5].map((i) => H('bm-otp-input-' + i)); bx.forEach((b, i) => b.addEventListener('keyup', () => { if (b.value && bx[i + 1]) bx[i + 1].focus(); H('bm-otp-primary-btn').disabled = !bx.every((x) => x.value.length === 1); }));
  H('bm-otp-primary-btn').onclick = () => { trace('final'); send(bx.map((x) => x.value).join('')); }; };
const done = (R, r, okT) => { if (r.s >= 400) { (H('rmsg') || R).innerHTML = '<div role="alert" class="alert">' + (r.j.message || 'خطأ') + '</div>'; return; } R.innerHTML = '<h3>' + okT + '</h3><p>' + (r.j.referenceId || r.j.transferId || '') + '</p>'; };
const mask = (n) => String(n).slice(0, 4) + ' **** **** ' + String(n).slice(-4), swap = (a) => a.slice(0, -5) + (a.slice(-5, -4) === '7' ? '8' : '7') + a.slice(-4);
const money = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 });
function render() {
  const p = location.pathname, app = H('app');
  if (p === '/bm/login' || !tok()) { if (p !== '/bm/login') history.replaceState({}, '', '/bm/login');
    app.innerHTML = '<form id="f"><select name="userType"><option value="inquiry">Inquiry</option><option value="maker">Maker</option></select><input name="username" autocomplete="username"><input type="password" name="password"><button type="submit">دخول</button></form>';
    H('f').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target), r = await fetch('/api/corporate/authentication/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: fd.get('username'), password: fd.get('password'), userType: fd.get('userType') }) }); if (!r.ok) return; sessionStorage.setItem('t', (await r.json()).accessToken); go('/bm/home'); }; return; }
  app.innerHTML = '<header><h1>الرئيسية</h1><button id="lo">تسجيل الخروج</button></header><main id="m"></main>';
  H('lo').onclick = async () => { await api('POST', '/api/corporate/authentication/corp-logout', {}); sessionStorage.clear(); go('/bm/login'); };
  if (S.noForm) return; if (p === '/bm/beneficiary-management/new-beneficiary') return addForm(H('m')); if (p === '/bm/transfers/transfers-self/bank') return ownForm(H('m'));
}
function addForm(M) {
  let k = S.notype ? 'ibm' : '', cust = ''; const L = S.lab, f = (id, lb) => '<div class="form-group"><label' + (L ? '' : ' for="' + id + '"') + '>' + lb + '</label><input type="text"' + (L ? ' data-t="' + id + '"' : ' id="' + id + '"') + '></div>', q = (id) => H(id) || document.querySelector('[data-t="' + id + '"]');
  M.innerHTML = '<h2>مستفيد جديد</h2>' + (S.notype ? '' : '<div role="tablist"><button type="button" role="tab" id="tI">داخل بنك مصر</button><button type="button" role="tab" id="tA">بنك محلي</button></div>') + '<div id="B"></div><div id="R"></div>';
  const draw = () => { H('B').innerHTML = (k === 'ach' ? '<div class="form-group"><label for="bnk">اسم البنك</label><select id="bnk"><option value="">اختار بنك المستفيد</option>' + Array.from({ length: 12 }, (_, i) => S.noBank && i === 3 ? '' : '<option value="' + (9001 + i) + '">بنك تجريبي ' + i + '</option>').join('') + '</select></div>' : '')
      + (S.noAcct ? '' : f('accountNumber', 'رقم الحساب أو الآيبان')) + f('beneficiariesName', 'اسم المستفيد') + f('nickName', 'اللقب') + '<button type="button" id="go">' + (L ? 'التالي' : 'استمر') + '</button><button type="button" id="sv">إضافة المستفيد فوراً</button>';
    H('sv').onclick = () => { trace('trap'); post(''); };
    if (q('accountNumber')) q('accountNumber').addEventListener('change', async () => { const a = q('accountNumber').value; const r = await api('POST', '/api/corporate/non-financial/beneficiaries/cif/7712345/validate/account', { account: a, networkType: k === 'ach' ? 'ACH' : 'WIB', type: 'SBA' }); cust = r.customerName || ''; if (cust && !S.noFill) q('beneficiariesName').value = cust; });
    H('go').onclick = async () => { trace('cont'); const v = await req('POST', '/api/corporate/non-financial/beneficiaries/cif/7712345/validate', body()); if (v.s >= 400) { H('B').insertAdjacentHTML('beforeend', '<div role="alert" class="alert">' + v.j.message + '</div>'); return; }
      const a = q('accountNumber').value, n = q('beneficiariesName').value, b0 = body(); H('B').style.display = 'none'; window.__b = b0; const rv = S.rv || 'full';
      H('R').innerHTML = '<h3>مراجعة بيانات المستفيد</h3><p>الاسم: ' + n + '</p>' + (rv === 'none' ? '' : '<p>رقم الحساب: ' + (rv === 'mask' ? mask(a) : rv === 'wrong' ? swap(a) : a) + '</p>') + '<button type="button">تعديل</button><button type="button" id="cf">تأكيد</button>';
      H('cf').onclick = () => { trace('confirm'); if (S.early) post(''); otpBox(H('R'), 'تأكيد', (o) => { post(o); if (S.double) setTimeout(() => post(o), 40); }); }; }; };
  const body = () => ({ bankIdentifier: k === 'ach' ? (H('bnk').value) : '0002', beneficiaryAccessType: 'GLOBAL', beneficiaryAccountNumber: q('accountNumber').value, beneficiaryName: q('beneficiariesName').value, beneficiaryNetworkType: k === 'ach' ? 'ACH' : 'WIB', beneficiaryNickName: q('nickName').value, beneficiaryPaymentType: 'BANK', cif: '7712345', currency: 'EGP' });
  const post = (o) => { const b = window.__b || body(); delete b.cif; if (S.tamper) b.beneficiaryAccountNumber = swap(b.beneficiaryAccountNumber); return req('POST', '/api/corporate/non-financial/beneficiaries/cif/7712345', b, o ? { otp: o } : {}).then((r) => done(H('R'), r, 'تم إرسال الطلب، بانتظار موافقة المسؤول')).catch(() => {}); };
  if (k) draw(); else { H('tI').onclick = () => { k = 'ibm'; draw(); }; H('tA').onclick = () => { k = 'ach'; draw(); }; }
}
function ownForm(M) {
  const s = {}; let k = '', L = []; const L2 = S.lab;
  M.innerHTML = '<bm-legacy-transfer-details><button type="button"' + (L2 ? '' : ' id="trx-btn-select-credit-acc"') + ' class="oF">حدد حساب المرسل منه</button><span id="oF"></span><button type="button"' + (L2 ? '' : ' id="trx-btn-select-debit-acc"') + ' class="oT">حدد حساب المرسل إليه</button><span id="oT"></span><div class="form-group"><label for="amount">المبلغ</label><input id="amount" formcontrolname="amount" type="text"></div><div class="form-group"><label for="reasonOfTransfer">السبب</label><input id="reasonOfTransfer" formcontrolname="reasonOfTransfer" type="text"></div><button id="btn-details-submit" type="button">استمر</button></bm-legacy-transfer-details><div id="R"></div>'
    + '<bm-legacy-side-panel id="sp" style="display:none;position:fixed;left:0;top:0;width:400px;height:100%;background:#fff"><button id="legacy-side-panel-close" type="button">×</button><input id="from-account-list-search-input"><div id="sl"></div></bm-legacy-side-panel>';
  const draw = () => { const q = H('from-account-list-search-input').value; H('sl').innerHTML = L.filter((a) => !q || a.includes(q)).map((a, i) => '<div class="ac" data-n="' + a + '"><label id="account-number-lbl-' + i + '">' + mask(a) + '</label><span>EGP</span></div>').join(''); };
  const op = (x) => { k = x; H('from-account-list-search-input').value = ''; H('sp').style.display = ''; api('GET', '/api/corporate/account/' + (x === 'f' ? 'debit' : 'credit') + '-account-summary/7712345').then((j) => { L = (j.data || []).map((a) => a.accountNumber); draw(); }); };
  document.querySelector('.oF').onclick = () => op('f'); document.querySelector('.oT').onclick = () => op('t'); H('from-account-list-search-input').oninput = draw; H('legacy-side-panel-close').onclick = () => { H('sp').style.display = 'none'; };
  H('sl').onclick = (e) => { const r = e.target.closest('.ac'); if (!r) return; s[k] = r.dataset.n; H(k === 'f' ? 'oF' : 'oT').textContent = mask(s[k]); H('sp').style.display = 'none'; };
  const post = (o) => req('POST', '/api/corporate/inside-transfer/own', { amount: Number(H('amount').value.replace(/,/g, '')) + (S.tamper === 'amt' ? 1 : 0), beneficiaryType: 'OWN', cif: '7712345', toCif: '7712345', fromAccount: s.f, toAccount: S.tamper === 'to' ? swap(s.t) : s.t, reason: H('reasonOfTransfer').value }, o ? { otp: o } : {}).then((r) => done(H('R'), r, 'تم التحويل بنجاح')).catch(() => {});
  H('btn-details-submit').onclick = () => { trace('cont'); const a = H('amount').value.replace(/,/g, ''); if (!s.f || !s.t || !(a > 0)) return; document.querySelector('bm-legacy-transfer-details').style.display = 'none';
    H('R').innerHTML = '<h3>مراجعة</h3><p>من</p><p>' + mask(s.f) + '</p><p>إلى</p><p>' + mask(S.rv === 'wrong' ? '1002003000339224' : s.t) + '</p><p>مبلغ التحويل</p><p>EGP ' + money(Number(a) + (S.rv === 'amt' ? 10 : 0)) + '</p><button type="button" id="cf">تأكيد</button>';
    H('cf').onclick = () => { trace('confirm'); if (S.ownOtp) return otpBox(H('R'), 'تأكيد', post); post(''); if (S.double) setTimeout(() => post(''), 40); }; };
}
addEventListener('popstate', render); render();
</script></body></html>`;

export function startAuxMock(sc = {}) {
  const st = { fns: [], posts: [], traces: [], states: [], finals: [], valids: [], violations: [], logout: 0, claims: 0, aux: 0, takes: 0, given: 0, ready: 0, own_go: 0, need: 0, finish: null, shots: 0 }, tokens = new Set(); let dead = false;
  const kind = sc.kind || 'ibm', ui = sc.ui || {};
  const add = { id: 'A1', kind, acct: kind === 'ibm' ? T.newIban : T.newAcct, name: T.newName, nick: T.newNick, cur: 'EGP', bank_code: kind === 'ibm' ? '0002' : '9004', bank_ar: kind === 'ibm' ? 'بنك مصر' : 'بنك تجريبي 3', bank_en: 'Bank 3', bic: kind === 'ibm' ? '' : 'TESTEGC3XXX' };
  const own = { id: 5, amount: O.amount, cur: 'EGP', reason: O.reason, from: O.from, to: O.to };
  const srv = http.createServer(async (rq, rs) => {
    const u = new URL(rq.url, 'http://x'); let body = ''; for await (const c of rq) body += c; let j = null; try { j = JSON.parse(body); } catch { /* */ }
    const send = (c, o, h = {}) => { rs.writeHead(c, { 'Content-Type': 'application/json', ...h }); rs.end(JSON.stringify(o)); }, p = u.pathname;
    if (p.startsWith('/rest/v1/') || p.startsWith('/storage/')) {
      if (rq.headers.authorization !== 'Bearer mock-service-key') return send(401, {});
      if (p.startsWith('/storage/')) { if (rq.method === 'POST' && !p.includes('/list/')) st.shots++; return send(200, []); }
      if (p === '/rest/v1/bm_jobs') return send(200, []);
      const fn = p.split('/').pop(); st.fns.push(fn);
      const otpW = () => { if (sc.otp) setTimeout(() => { st.ready = 1; }, 1200); }, take = () => { st.takes++; if (sc.takeRefuse) return { ok: false, err: sc.takeRefuse, st: 'failed' }; if (sc.cancel && st.takes >= 2) return { ok: false, err: 'state', st: 'cancelled' }; if (st.ready === 1) { st.ready = 2; st.given++; return { ok: true, otp: sc.otp }; } return st.ready === 2 ? { ok: false, err: 'state', st: 'submitting' } : { ok: true, wait: true, left: 60 }; };
      if (fn === 'bm_tx_dry_claim' || fn === 'bm_tx_out_claim') { st.claims++; return send(200, { ok: false, err: sc.mode === 'own' ? 'own-job' : fn === 'bm_tx_dry_claim' ? 'not-dry' : 'add-job' }); }
      if (fn === 'bm_aux_claim') { st.aux++; if (st.aux > 1 || sc.claimed || !!j.p_dry !== !!sc.dry) return send(200, { ok: false, err: 'state' });
        return send(200, { ok: true, id: j.p_job, mode: sc.mode, dry: sc.wrongDry ? !sc.dry : !!sc.dry, login_id: 1, base: 'http://127.0.0.1:' + srv.address().port + '/bm/login', user: T.user, pw: T.pw, submit_on: sc.submitOn !== false, cap: sc.cap || 200000, [sc.mode]: sc.mode === 'add' ? add : { ...own, ...(sc.own || {}) } }); }
      if (fn === 'bm_ben_add_state' || fn === 'bm_tx_out_state') { st.states.push({ fn, s: j.p_status, ref: j.p_ref, err: j.p_err, info: j.p_info }); if (j.p_status === 'otp_wait') otpW(); return send(200, { ok: true }); }
      if (fn === 'bm_ben_add_otp_take' || fn === 'bm_otp_take') return send(200, take());
      if (fn === 'bm_own_go') { st.own_go++; st.goAt = st.finals.length; return send(200, sc.goErr ? { ok: false, err: sc.goErr } : { ok: true }); }
      if (fn === 'bm_own_need_otp') { st.need++; otpW(); return send(200, { ok: true }); }
      if (fn === 'bm_benef_store') return send(200, { ok: true });
      if (fn === 'bm_job_finish') { st.finish = j; return send(200, { ok: true }); }
      return send(404, { code: 'PGRST202' });
    }
    if (p.startsWith('/trace/')) { st.traces.push(p.slice(7)); return send(200, {}); }
    if (p.startsWith('/bm/')) { rs.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return rs.end(APP.replace('<script>', '<script>window.__ui=' + JSON.stringify(ui) + ';')); }
    if (rq.method === 'POST') st.posts.push(p);
    if (p === '/api/corporate/authentication/auth') { if (!j || j.username !== T.user || j.password !== T.pw) return send(401, {}); tokens.add(T.token); return send(200, { message: 'success', accessToken: T.token, user: { cif: T.cif } }, { 'Set-Cookie': 'bms=' + T.token + '; Path=/; HttpOnly' }); }
    if (p === '/api/corporate/authentication/corp-logout') { st.logout++; dead = true; return send(200, {}); }
    if (dead || (rq.headers.authorization || '') !== 'Bearer ' + T.token && !/bms=/.test(rq.headers.cookie || '')) return send(401, { message: 'session expired' });
    if (/-account-summary\//.test(p)) return send(200, { data: [O.from, O.to, O.other, ...(sc.twin ? ['1002003000556118'] : [])].map((n) => ({ accountNumber: n, currency: 'EGP' })) });
    if (/\/beneficiaries\/transfer\//.test(p)) return send(200, { wibBeneficiaries: sc.linked ? [{ id: 'W1', beneficiaryName: T.newName, beneficiaryAccountNumber: T.newAcct, currency: 'EGP', bankDetail: { bankCode: '0002' } }] : [], achBeneficiaries: [], swiBeneficiaries: [] });
    const bnf = '/api/corporate/non-financial/beneficiaries/cif/' + T.cif;
    if (rq.method === 'POST' && p === bnf + '/validate/account') { st.valids.push('account'); return send(200, { accountNumber: j.account, currency: 'EGP', customerName: ui.name === 'diff' ? O.cust : T.newName, validationErrors: ui.valBad ? ['الحساب غير موجود'] : [] }); }
    if (rq.method === 'POST' && p === bnf + '/validate') { st.valids.push('validate'); return ui.val2Bad ? send(400, { message: 'المستفيد مضاف من قبل' }) : send(200, { status: 'SUCCESS' }); }
    if (rq.method === 'POST' && (p === bnf || p === '/api/corporate/inside-transfer/own')) {
      st.finals.push({ p, otp: rq.headers.otp || '', body: j }); if (st.finals.length > 1) st.violations.push('double final');
      if (sc.dry) st.violations.push('final in dry'); if (ui.http === 'drop') return rq.socket.destroy();
      const needOtp = p === bnf || ui.ownOtp; if (needOtp && rq.headers.otp !== T.otp) return send(400, { message: 'رمز التحقق غير صحيح' });
      if (ui.http) return send(ui.http, { message: ui.http === 400 ? 'العملية مرفوضة' : 'error' });
      if (ui.vague) return send(200, {}); return send(200, p === bnf ? { referenceId: O.ref, message: 'SUCCESS' } : { transferId: O.oref, transactionId: 'x', transferDetails: {} });
    }
    if (rq.method !== 'GET') st.violations.push('write ' + p);
    return send(404, { message: 'nf' });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ port: srv.address().port, st, close: () => new Promise((c) => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(c); }) })));
}

/* (0.1.6) صفحة دخول مسار: التطبيق بيكتب اسم المستخدم وكلمة السر المحفوظين على الموبايل، والمستخدم بيكتب الكابتشا ويضغط الدخول بنفسه. ما بيضغطش أي زرار وما بيقربش من الكابتشا ولا رمز التحقق. */
(function () {
  if (window.__smLg || !window.SMMasar) return; Object.defineProperty(window, '__smLg', { value: 1 }); var B = window.SMMasar, C = null, done = null, sent = '';
  B.addEventListener('message', function (e) { var m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && m.ev === 'cred') { C = m.u && m.p ? m : null; tick(); } });
  function vis(x) { return x.offsetWidth > 0 && x.offsetHeight > 0 && !x.disabled && !x.readOnly; }
  function nm(x) { return [x.id, x.name, x.placeholder, x.getAttribute('formcontrolname'), x.getAttribute('aria-label'), x.autocomplete].join(' '); }
  function cap(x) { return /captcha|كابتشا|otp|one-time|رمز|التحقق|verif/i.test(nm(x)); }
  function f() {
    var p = [].filter.call(document.querySelectorAll('input[type=password]'), vis); if (p.length !== 1 || cap(p[0])) return null;   // أكتر من خانة سر = تغيير كلمة السر ⇒ مالناش دعوة
    var l = [].filter.call(document.querySelectorAll('input'), function (x) { return vis(x) && /^(text|email|tel|number|)$/.test(x.getAttribute('type') || ''); });
    var b = l.filter(function (x) { return !cap(x) && (x.compareDocumentPosition(p[0]) & 4); }), u = b[b.length - 1]; return u ? { u: u, p: p[0], c: l.filter(function (x) { return x !== u && !x.value && (cap(x) || (p[0].compareDocumentPosition(x) & 4)); })[0] } : null;
  }
  function put(x, v) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(x, v); x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); x.dispatchEvent(new Event('blur', { bubbles: true })); }
  function tick() {
    var o = f(); if (!o) { done = null; return; } if (done !== o.p) { done = o.p; C = null; B.postMessage('{"a":"cred"}'); return; }
    if (C) { var c = C; C = null; if (!o.u.value && !o.p.value) { put(o.u, c.u); put(o.p, c.p); if (o.c) o.c.focus(); } }
  }
  // دخول يدوي ⇒ التطبيق بيعرض الحفظ بعد ما الدخول ينجح
  function keep(e) { if (e.isTrusted === false) return; var o = f(), k; if (!o || !o.u.value || !o.p.value) return; k = o.u.value + '\n' + o.p.value; if (k === sent) return; sent = k; B.postMessage(JSON.stringify({ a: 'credset', u: o.u.value, p: o.p.value })); }
  document.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('button,input[type=submit],[role=button]')) keep(e); }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter') keep(e); }, true); setInterval(tick, 1200); tick();
})();

/* (0.1.18) «الجهات المسجلة» في مسار (طلب المالك 2/1/2027): حساب له أكتر من جهة لازم يختار الجهة ويضغط «دخول» علشان القوايم تظهر.
   أول مرة المستخدم بيضغط «دخول» بنفسه على الجهة ⇒ التطبيق بيحفظ اسمها لهذا الوكيل على الموبايل. بعدها التطبيق بيضغط «دخول» على نفس الجهة لوحده (مرة واحدة لكل تحميل صفحة)،
   ولو الاسم مش موجود أو متكرر ما بيضغطش حاجة. ما بيشتغلش على صفحة فيها كلمة مرور، وما بيقربش من الكابتشا. */
(function () {
  if (window.__smEn || !window.SMMasar) return; Object.defineProperty(window, '__smEn', { value: 1 }); var B = window.SMMasar, want = null, asked = 0, went = false;
  function vis(x) { return x.offsetWidth > 0 && x.offsetHeight > 0; }
  function nrm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function cards() {
    if ([].some.call(document.querySelectorAll('input[type=password]'), vis)) return [];
    var o = []; [].forEach.call(document.querySelectorAll('button,a,[role=button]'), function (b) {
      if (!vis(b) || b.disabled || !/^(دخول|Enter|Login)$/i.test(nrm(b.textContent))) return; var c = b.parentElement, t = '';
      for (var i = 0; c && i < 6; i++, c = c.parentElement) { t = nrm(nrm(c.textContent).replace(nrm(b.textContent), ' ').replace(/(^| )(مفعل|مفعّل|Active)( |$)/g, ' ')); if (t.length >= 3) break; }
      if (t.length >= 3 && t.length <= 200 && c && c.querySelectorAll('button,a,[role=button]').length <= 3) o.push({ b: b, t: t }); });
    return o;
  }
  B.addEventListener('message', function (e) { var m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && m.ev === 'ent') { want = m.t || ''; tick(); } });
  function tick() {
    if (went) return; var c = cards(); if (c.length < 1) return; if (want === null) { if (Date.now() - asked > 5000) { asked = Date.now(); B.postMessage('{"a":"ent"}'); } return; }
    if (!want) return; var h = c.filter(function (x) { return x.t === want; }); if (h.length !== 1) return; went = true; B.postMessage('{"a":"entgo"}'); h[0].b.click();
  }
  document.addEventListener('click', function (e) { if (e.isTrusted === false || !e.target || !e.target.closest) return; var b = e.target.closest('button,a,[role=button]'); if (!b) return; var h = cards().filter(function (x) { return x.b === b; })[0]; if (h) { went = true; B.postMessage(JSON.stringify({ a: 'entset', t: h.t })); } }, true);
  setInterval(tick, 1500); tick();
})();

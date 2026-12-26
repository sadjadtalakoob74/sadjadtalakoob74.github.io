// Applies landing-page text edited in the console ("Landing page" tab).
// Overrides come from public.site_content (key = 'landing'), a flat object like
// {"hero.lead": "...", "contact.email": "..."}. Elements opt in with:
//   data-c="key"          replace the text   ({year} becomes the current year;
//                         data-c-rich also turns *word* into italics)
//   data-c-href="key"     replace the link target (https://, /path or #anchor)
//   data-c-mailto="key"   replace a mailto: link with the given e-mail address
//   data-c-title="hero"   the two-line headline (hero.title1 / hero.title2)
// Anything not overridden keeps the static HTML, which is also the fallback if
// the request fails. Values are always inserted as text, never as HTML.
// Inside the console's preview iframe it applies drafts sent by postMessage instead.
(function () {
  'use strict';
  var cfg = window.ABRAK_CONFIG;
  if (!cfg || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;

  var CACHE_KEY = 'abrak_content_v1';
  var KEY_RE = /^[a-z0-9._-]+$/;
  var EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  var year = String(new Date().getFullYear());
  var touched = [];

  // ----- originals (so drafts and resets can restore the static page) -----
  function remember(el) {
    if (el.__abrakOrig) return;
    el.__abrakOrig = { html: el.innerHTML, href: el.getAttribute('href'), target: el.getAttribute('target'), rel: el.getAttribute('rel') };
    touched.push(el);
  }
  function restoreAttr(el, name, value) {
    if (value === null) el.removeAttribute(name); else el.setAttribute(name, value);
  }
  function revert() {
    touched.forEach(function (el) {
      var o = el.__abrakOrig;
      el.innerHTML = o.html;
      restoreAttr(el, 'href', o.href);
      restoreAttr(el, 'target', o.target);
      restoreAttr(el, 'rel', o.rel);
    });
  }
  function meta(selector) { return document.head.querySelector(selector); }
  var seoOrig = {
    title: document.title,
    desc: (meta('meta[name="description"]') || {}).content,
    ogTitle: (meta('meta[property="og:title"]') || {}).content,
    ogDesc: (meta('meta[property="og:description"]') || {}).content
  };
  var heroTitle = document.querySelector('[data-c-title="hero"]');
  var heroDefaults = heroTitle ? {
    one: heroTitle.firstChild ? heroTitle.firstChild.textContent : '',
    two: (heroTitle.querySelector('span') || {}).textContent || ''
  } : null;

  // ----- helpers -----------------------------------------------------------
  function each(selector, fn) { Array.prototype.forEach.call(document.querySelectorAll(selector), fn); }
  function safeHref(u) {
    if (/^#[\w-]*$/.test(u)) return u;
    if (/^\/(?!\/)\S*$/.test(u)) return u;
    try {
      var x = new URL(u);
      if (x.protocol === 'https:' || x.protocol === 'http:') return x.href;
    } catch (e) { /* not a URL */ }
    return '';
  }
  function setText(el, v) {
    remember(el);
    var text = v.replace(/\{year\}/g, year);
    el.textContent = '';
    if (el.hasAttribute('data-c-rich')) {
      text.split(/(\*[^*]+\*)/).forEach(function (part) {
        if (!part) return;
        if (/^\*[^*]+\*$/.test(part)) {
          var em = document.createElement('em');
          em.textContent = part.slice(1, -1);
          el.appendChild(em);
        } else {
          el.appendChild(document.createTextNode(part));
        }
      });
    } else {
      el.textContent = text;
    }
  }
  function setMeta(selector, value) { var m = meta(selector); if (m && value != null) m.setAttribute('content', value); }

  // ----- apply -------------------------------------------------------------
  function apply(values) {
    revert();
    values = values && typeof values === 'object' ? values : {};
    Object.keys(values).forEach(function (k) {
      var v = values[k];
      if (typeof v !== 'string' || !KEY_RE.test(k)) return;
      v = v.trim();
      if (!v) return;
      if (k === 'contact.email' && !EMAIL_RE.test(v)) return;
      each('[data-c="' + k + '"]', function (el) { setText(el, v); });
      each('[data-c-href="' + k + '"]', function (el) {
        var u = safeHref(v);
        if (!u) return;
        remember(el);
        el.setAttribute('href', u);
        if (/^https?:/i.test(u) && u.indexOf(location.origin) !== 0) { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener'); }
      });
      each('[data-c-mailto="' + k + '"]', function (el) {
        if (!EMAIL_RE.test(v)) return;
        remember(el);
        el.setAttribute('href', 'mailto:' + v);
      });
    });

    if (heroTitle && (values['hero.title1'] || values['hero.title2'])) {
      remember(heroTitle);
      var one = (values['hero.title1'] || '').trim() || heroDefaults.one;
      var two = (values['hero.title2'] || '').trim() || heroDefaults.two;
      var span = document.createElement('span');
      span.textContent = two;
      heroTitle.textContent = '';
      heroTitle.appendChild(document.createTextNode(one));
      heroTitle.appendChild(document.createElement('br'));
      heroTitle.appendChild(span);
    }

    var t = (values['seo.title'] || '').trim();
    var d = (values['seo.description'] || '').trim();
    document.title = t || seoOrig.title;
    setMeta('meta[property="og:title"]', t || seoOrig.ogTitle);
    setMeta('meta[name="description"]', d || seoOrig.desc);
    setMeta('meta[property="og:description"]', d || seoOrig.ogDesc);

    // Built-in section visibility (hide section + matching nav link).
    var hiddenList = Array.isArray(values['sections.hidden']) ? values['sections.hidden'] : [];
    ['portfolio', 'services', 'studio', 'contact'].forEach(function (id) {
      var isHidden = hiddenList.indexOf(id) !== -1;
      var sec = document.getElementById(id);
      if (sec) sec.hidden = isHidden;
      each('.nav-links a[href="#' + id + '"]', function (a) {
        if (a.parentElement) a.parentElement.hidden = isHidden;
      });
    });

    // Custom sections added from the console.
    each('.section--custom', function (el) { el.remove(); });
    var customList = Array.isArray(values['sections.custom']) ? values['sections.custom'] : [];
    var mainEl = document.querySelector('main');
    var anchor = document.getElementById('contact');
    if (mainEl && customList.length) {
      customList.forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        var title = (item.title || '').trim();
        var body = (item.body || '').trim();
        var overline = (item.overline || '').trim();
        if (!title && !body) return;
        var sec = document.createElement('section');
        sec.className = 'section services section--custom';
        var box = document.createElement('div');
        box.className = 'container';
        if (overline) {
          var ov = document.createElement('p');
          ov.className = 'overline';
          ov.textContent = overline;
          box.appendChild(ov);
        }
        if (title) {
          var h2 = document.createElement('h2');
          h2.className = 'section-title';
          h2.textContent = title;
          box.appendChild(h2);
        }
        if (body) {
          var p = document.createElement('p');
          p.className = 'section-lead';
          p.textContent = body;
          box.appendChild(p);
        }
        var btnLabel = (item.buttonLabel || '').trim();
        var btnUrl = safeHref((item.buttonUrl || '').trim());
        if (btnLabel && btnUrl) {
          var pBtn = document.createElement('p');
          pBtn.style.marginTop = '20px';
          var a = document.createElement('a');
          a.className = 'btn btn-gold';
          a.textContent = btnLabel;
          a.setAttribute('href', btnUrl);
          if (/^https?:/i.test(btnUrl) && btnUrl.indexOf(location.origin) !== 0) {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener');
          }
          pBtn.appendChild(a);
          box.appendChild(pBtn);
        }
        sec.appendChild(box);
        if (anchor && anchor.parentElement === mainEl) mainEl.insertBefore(sec, anchor);
        else mainEl.appendChild(sec);
      });
    }
  }

  // ----- console preview ---------------------------------------------------
  var inPreview = window.parent !== window;
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin) return;
    var d = e.data;
    if (d && d.type === 'abrak-content-preview' && d.values && typeof d.values === 'object') apply(d.values);
  });
  if (inPreview) return;

  // ----- public page: cached copy first, then the network ------------------
  try {
    var cached = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (cached && typeof cached === 'object') apply(cached);
  } catch (e) { /* no cache */ }

  var ctl = ('AbortController' in window) ? new AbortController() : null;
  var timer = ctl && setTimeout(function () { ctl.abort(); }, 8000);
  fetch(cfg.supabaseUrl + '/rest/v1/site_content?key=eq.landing&select=value', {
    headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey },
    signal: ctl ? ctl.signal : undefined
  }).then(function (r) {
    if (timer) clearTimeout(timer);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (rows) {
    if (!Array.isArray(rows)) throw new Error('bad response');
    var values = (rows[0] && rows[0].value) || {};
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(values)); } catch (e) { /* private mode */ }
    apply(values);
  }).catch(function () { /* keep the static HTML */ });
})();

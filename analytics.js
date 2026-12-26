// Abrak Studio analytics: first-party events to Supabase (`track` Edge Function)
// plus Firebase Analytics (GA4) when firebase.measurementId is configured.
//
// Privacy: no cookies, no IPs. Anonymous random ids live in localStorage /
// sessionStorage. Honours Do Not Track and an opt-out flag (set automatically
// for admins who sign in to /console/ on this browser).
(function () {
  var cfg = window.ABRAK_CONFIG;
  window.abrakTrack = function () {}; // safe no-op until enabled
  if (!cfg || !cfg.supabaseUrl) return;

  var host = location.hostname;
  // Staging (GitHub Pages) shares the live database, so its visits must not count.
  var dev = host === 'localhost' || host === '127.0.0.1' || /\.github\.io$/.test(host);
  try {
    if (localStorage.getItem('abrak_no_track') === '1') return;
    if (dev && localStorage.getItem('abrak_track_dev') !== '1') return;
  } catch (e) { /* storage blocked: still fine, ids fall back to memory */ }
  if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;

  // ----- anonymous ids ----------------------------------------------------
  function rid() {
    var b = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function stored(store, key) {
    try {
      var v = store.getItem(key);
      if (!v) { v = rid(); store.setItem(key, v); }
      return v;
    } catch (e) { return stored.mem || (stored.mem = rid()); }
  }
  var vid = stored(localStorage, 'abrak_vid');
  var sid = stored(sessionStorage, 'abrak_sid');

  // ----- page context -----------------------------------------------------
  var path = location.pathname.replace(/index\.html$/, '') || '/';
  var m = path.match(/^\/apps\/([a-z0-9-]+)\/?$/);
  var pageApp = m ? m[1] : null;
  var qs = new URLSearchParams(location.search);
  function refHost() {
    try {
      var h = document.referrer ? new URL(document.referrer).hostname : '';
      return h && h !== host ? h.replace(/^www\./, '') : null;
    } catch (e) { return null; }
  }
  var STORES = {
    'play.google.com': 'Google Play',
    'cafebazaar.ir': 'Cafe Bazaar',
    'apps.apple.com': 'App Store',
    'myket.ir': 'Myket'
  };

  // ----- firebase analytics (optional) ------------------------------------
  var fb = null, fbQueue = [];
  if (cfg.firebase && cfg.firebase.measurementId) {
    Promise.all([
      import('https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.0.0/firebase-analytics.js')
    ]).then(function (mod) {
      return mod[1].isSupported().then(function (ok) {
        if (!ok) return;
        var app = mod[0].initializeApp(cfg.firebase, 'site-analytics');
        fb = { a: mod[1].getAnalytics(app), log: mod[1].logEvent };
        fbQueue.splice(0).forEach(function (q) { fb.log(fb.a, q[0], q[1]); });
      });
    }).catch(function () { /* analytics must never break the page */ });
  }
  function toFirebase(name, ev) {
    if (name === 'page_view') return; // GA4 sends page_view itself
    var params = { page_path: ev.p };
    if (ev.a) params.app_slug = ev.a;
    if (ev.l) params.link_label = ev.l;
    if (ev.u) params.link_url = ev.u;
    if (ev.k) params.link_kind = ev.k;
    if (fb) fb.log(fb.a, name, params); else if (fbQueue.length < 50) fbQueue.push([name, params]);
  }

  // ----- transport: batched, beacon on unload ----------------------------
  var queue = [], timer = null;
  var endpoint = cfg.supabaseUrl + '/functions/v1/track';
  function send(useBeacon) {
    if (!queue.length) return;
    var payload = JSON.stringify({ vid: vid, sid: sid, lang: navigator.language || '', events: queue.splice(0, 20) });
    var ok = false;
    if (useBeacon && navigator.sendBeacon) {
      try { ok = navigator.sendBeacon(endpoint, new Blob([payload], { type: 'text/plain' })); } catch (e) { /* fall through */ }
    }
    if (!ok) {
      try {
        // text/plain keeps this a "simple" request: no CORS preflight.
        fetch(endpoint, { method: 'POST', body: payload, keepalive: true, headers: { 'Content-Type': 'text/plain' } })
          .catch(function () {});
      } catch (e) { /* ignore */ }
    }
    if (queue.length) send(useBeacon);
  }
  function track(name, props) {
    var ev = { e: name, p: path };
    props = props || {};
    if (props.a !== undefined ? props.a : pageApp) ev.a = props.a !== undefined ? props.a : pageApp;
    if (props.l) ev.l = String(props.l).slice(0, 80);
    if (props.u) ev.u = String(props.u).slice(0, 300);
    if (props.k) ev.k = props.k;
    if (props.r) ev.r = props.r;
    if (props.us) { ev.us = props.us; ev.um = props.um; ev.uc = props.uc; }
    queue.push(ev);
    toFirebase(name, ev);
    clearTimeout(timer);
    timer = setTimeout(function () { send(false); }, 800);
  }
  window.abrakTrack = function (name, props) { try { track(name, props); } catch (e) { /* never throw */ } };
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') send(true); });
  window.addEventListener('pagehide', function () { send(true); });

  // ----- events -----------------------------------------------------------
  var pv = { r: refHost() };
  if (qs.get('utm_source')) { pv.us = qs.get('utm_source'); pv.um = qs.get('utm_medium'); pv.uc = qs.get('utm_campaign'); }
  track('page_view', pv);

  var txt = function (el) { return (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80); };

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var shot = t.closest('.shot');
    if (shot) { track('screenshot_open', { l: shot.getAttribute('data-alt') || 'screenshot' }); return; }

    var opener = t.closest('[data-open-support]');
    if (opener) { track('support_open', { l: opener.closest('.nav') ? 'nav' : 'contact', k: 'ui', a: null }); return; }

    var a = t.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href') || '';

    if (/^mailto:/i.test(href)) { track('email_click', { k: 'email', l: 'email', u: href.split('?')[0] }); return; }

    var url;
    try { url = new URL(a.href, location.href); } catch (err) { return; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    if (url.host !== location.host) {
      var store = STORES[url.hostname.replace(/^www\./, '')];
      if (store) track('store_click', { k: 'store', l: store, u: url.href });
      else track('outbound_click', { k: 'outbound', l: txt(a) || url.hostname, u: url.href });
      return;
    }

    var slug = url.pathname.match(/^\/apps\/([a-z0-9-]+)\/?$/);
    if (slug && a.closest('.card')) {
      track('app_card_click', { a: slug[1], k: 'internal', l: txt(a.closest('.card').querySelector('h3') || a) });
    }
  }, true);

  // How far down the home page people get.
  if ('IntersectionObserver' in window) {
    var seen = {};
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting && !seen[en.target.id]) {
          seen[en.target.id] = 1;
          track('section_view', { k: 'section', l: en.target.id, a: null });
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.4 });
    ['portfolio', 'studio', 'contact'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) io.observe(el);
    });
  }
})();

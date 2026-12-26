// Renders the Abrak Services section from Supabase (managed in the console under "Services").
// The static HTML already in #services is the fallback: if the request fails or
// the table is empty/missing, nothing is changed. Also populates window.ABRAK_SERVICES
// so support.js tailors the inquiry dialog for any service added in the console.
(function () {
  'use strict';
  var cfg = window.ABRAK_CONFIG;
  if (!cfg || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;

  var CACHE_KEY = 'abrak_services_v1';
  var BUCKET_URL = cfg.supabaseUrl + '/storage/v1/object/public/portfolio/';
  var list = document.querySelector('#services ul.cards');
  if (!list) return;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function imageUrl(p) {
    if (!p) return '';
    return (p.charAt(0) === '/' || /^https?:\/\//i.test(p)) ? p : BUCKET_URL + p;
  }
  function readCache() {
    try { var c = JSON.parse(sessionStorage.getItem(CACHE_KEY)); return c && Array.isArray(c.d) ? c.d : null; }
    catch (e) { return null; }
  }
  function fetchServices() {
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctl && setTimeout(function () { ctl.abort(); }, 8000);
    return fetch(cfg.supabaseUrl + '/rest/v1/studio_services?select=*&order=sort_order.asc,created_at.asc', {
      headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey },
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error('bad response');
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: rows })); } catch (e) {}
      return rows;
    });
  }

  function render(services) {
    var visible = services.filter(function (s) { return s.status !== 'hidden'; });
    if (!visible.length) return;
    window.ABRAK_SERVICES = window.ABRAK_SERVICES || {};
    var items = visible.map(function (s) {
      window.ABRAK_SERVICES[s.slug] = {
        name: s.name,
        title: s.inquiry_title || ('Ask about ' + s.name),
        lead: s.inquiry_lead || ('Tell us how you want to use ' + s.name + ' in your project.'),
        placeholder: s.inquiry_placeholder || ('Tell us about your project and what you need from ' + s.name + '...')
      };
      var li = el('li', 'card card--live');
      var icon = imageUrl(s.icon_path);
      if (icon) {
        var im = el('img', 'card-icon');
        im.setAttribute('src', icon);
        im.setAttribute('alt', '');
        im.setAttribute('width', '256');
        im.setAttribute('height', '256');
        li.appendChild(im);
      }
      var body = el('div', 'card-body');
      var h3 = el('h3');
      var link = el('a', 'card-link', s.name);
      link.setAttribute('href', '#contact');
      link.setAttribute('data-open-support', '');
      link.setAttribute('data-service', s.slug);
      h3.appendChild(link);
      body.appendChild(h3);
      if (s.card_blurb) body.appendChild(el('p', null, s.card_blurb));
      var dev = s.status === 'development';
      var tagText = dev ? 'Under development' : (s.badge || 'Service');
      body.appendChild(el('span', 'card-tag' + (dev ? ' card-tag--dev' : ''), tagText));
      li.appendChild(body);
      var star = el('span', 'card-star', '\u2605');
      star.setAttribute('aria-hidden', 'true');
      li.appendChild(star);
      return li;
    });
    list.replaceChildren.apply(list, items);
  }

  var cached = readCache();
  if (cached) render(cached);
  fetchServices().then(render).catch(function () {});
})();

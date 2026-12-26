// Renders the portfolio from Supabase (managed in the console under "Portfolio").
// - Home page: rebuilds the cards in #portfolio.
// - /apps/<slug>/: rebuilds the header, screenshots and about text.
// The static HTML already in each page is the fallback: if the request fails, or
// the table is empty/missing, nothing is changed. Public reads only return apps
// that are not hidden (RLS), and every value is inserted as text, never as HTML.
(function () {
  'use strict';
  var cfg = window.ABRAK_CONFIG;
  if (!cfg || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;

  var CACHE_KEY = 'abrak_portfolio_v1';
  var BUCKET_URL = cfg.supabaseUrl + '/storage/v1/object/public/portfolio/';
  var STORE_ICONS = {
    'Google Play': { src: '/assets/img/stores/google-play.svg', w: 22, h: 24 },
    'Cafe Bazaar': { src: '/assets/img/stores/cafe-bazaar.svg', w: 23, h: 24 }
  };

  var isAppPage = document.body.classList.contains('app-page');
  var homeList = document.querySelector('#portfolio ul.cards');
  var slug = (location.pathname.match(/^\/apps\/([a-z0-9-]+)\/?$/) || [])[1] || null;
  var localPreview = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var staticHomeCards = homeList ? Array.prototype.map.call(homeList.children, function (li) { return li.cloneNode(true); }) : [];
  if (!homeList && !(isAppPage && slug)) return;

  // ----- helpers ----------------------------------------------------------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function attrs(n, map) {
    Object.keys(map).forEach(function (k) { n.setAttribute(k, map[k]); });
    return n;
  }
  function img(src, alt, cls, w, h, lazy) {
    var n = attrs(el('img', cls), { src: src, alt: alt || '' });
    if (w) { n.setAttribute('width', w); n.setAttribute('height', h || w); }
    if (lazy) n.setAttribute('loading', 'lazy');
    return n;
  }
  function imageUrl(p) {
    if (!p) return '';
    return (p.charAt(0) === '/' || /^https?:\/\//i.test(p)) ? p : BUCKET_URL + p;
  }
  function safeUrl(u) {
    try {
      var x = new URL(u, location.href);
      return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : '';
    } catch (e) { return ''; }
  }
  function isLocalHref(u) {
    if (!u) return false;
    if (u.charAt(0) === '/' && u.charAt(1) !== '/') return true;
    var abs = safeUrl(u);
    return !!abs && abs.indexOf(location.origin) === 0;
  }
  function cardSlug(li) {
    var a = li.querySelector('a.card-link');
    var m = a && (a.getAttribute('href') || '').match(/\/apps\/([a-z0-9-]+)/);
    return m ? m[1] : '';
  }
  function linkButton(l, gold) {
    var href = safeUrl(l.url);
    var isStore = l.kind !== 'web';
    var a1 = attrs(el('a', 'btn ' + (gold ? 'btn-gold' : 'btn-light')), { href: href });
    if (!isLocalHref(l.url)) { a1.setAttribute('target', '_blank'); a1.setAttribute('rel', 'noopener'); }
    var ico = isStore && STORE_ICONS[l.label];
    if (ico) a1.appendChild(attrs(img(ico.src, '', 'store-ico', ico.w, ico.h), {}));
    a1.appendChild(document.createTextNode((isStore ? 'Get it on ' : '') + l.label));
    return a1;
  }
  function setMeta(selector, attr, value, create) {
    var m = document.head.querySelector(selector);
    if (!m && create) { m = document.createElement(create.tag); Object.keys(create.attrs).forEach(function (k) { m.setAttribute(k, create.attrs[k]); }); document.head.appendChild(m); }
    if (m) m.setAttribute(attr, value);
  }

  // ----- data -------------------------------------------------------------
  function readCache() {
    try { var c = JSON.parse(sessionStorage.getItem(CACHE_KEY)); return c && Array.isArray(c.d) ? c.d : null; }
    catch (e) { return null; }
  }
  function fetchApps() {
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctl && setTimeout(function () { ctl.abort(); }, 8000);
    return fetch(cfg.supabaseUrl + '/rest/v1/portfolio_apps?select=*&order=sort_order.asc,created_at.asc', {
      headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey },
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error('bad response');
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: rows })); } catch (e) { /* private mode */ }
      return rows;
    });
  }

  // ----- home cards -------------------------------------------------------
  function renderCards(apps) {
    var items = apps.filter(function (a) { return a.status !== 'hidden'; }).map(function (a) {
      var li = el('li', 'card card--live');
      var icon = imageUrl(a.icon_path);
      if (icon) {
        if (a.icon_crop) {
          var wrap = el('span', 'card-icon card-icon--crop');
          wrap.appendChild(img(icon, '', null, 256));
          li.appendChild(wrap);
        } else {
          li.appendChild(img(icon, '', 'card-icon', 256));
        }
      }
      var body = el('div', 'card-body');
      var h3 = el('h3');
      var link = el('a', 'card-link', a.name);
      link.setAttribute('href', '/apps/' + encodeURIComponent(a.slug) + '/');
      h3.appendChild(link);
      body.appendChild(h3);
      if (a.card_blurb) body.appendChild(el('p', null, a.card_blurb));
      var dev = a.status === 'development';
      body.appendChild(el('span', 'card-tag' + (dev ? ' card-tag--dev' : ''), dev ? 'Under development' : 'Available now'));
      li.appendChild(body);
      li.appendChild(attrs(el('span', 'card-star', '\u2605'), { 'aria-hidden': 'true' }));
      return li;
    });
    if (localPreview) {
      var seen = {};
      apps.forEach(function (a) { seen[a.slug] = true; });
      staticHomeCards.forEach(function (li) {
        var s = cardSlug(li);
        if (s && !seen[s]) items.push(li.cloneNode(true));
      });
    }
    homeList.replaceChildren.apply(homeList, items);
  }

  // ----- app page ---------------------------------------------------------
  function renderAppPage(a) {
    var main = document.getElementById('app');
    if (!main) return;
    var head = main.querySelector('.app-head');
    var shots = main.querySelector('.app-shots');
    var about = main.querySelector('.app-about');
    var dev = a.status === 'development';
    var paragraphs = Array.isArray(a.about) ? a.about : [];

    document.title = a.name + ' \u00b7 Abrak Studio';
    var desc = ((a.tagline || '') + ' ' + (paragraphs[0] || '')).trim();
    setMeta('meta[name="description"]', 'content', desc, { tag: 'meta', attrs: { name: 'description' } });
    setMeta('meta[property="og:title"]', 'content', a.name + ' \u00b7 Abrak Studio', { tag: 'meta', attrs: { property: 'og:title' } });
    setMeta('meta[property="og:description"]', 'content', desc, { tag: 'meta', attrs: { property: 'og:description' } });
    if (a.icon_path) setMeta('meta[property="og:image"]', 'content', new URL(imageUrl(a.icon_path), location.href).href, { tag: 'meta', attrs: { property: 'og:image' } });
    setMeta('link[rel="canonical"]', 'href', location.origin + '/apps/' + a.slug + '/', { tag: 'link', attrs: { rel: 'canonical' } });
    var robots = document.head.querySelector('meta[name="robots"]');
    if (robots) robots.remove();

    // Head: icon, name, tagline, note, buttons.
    var copy = el('div', 'app-head-copy');
    copy.appendChild(el('p', 'overline', 'App'));
    copy.appendChild(attrs(el('h1', null, a.name), { id: 'app-title' }));
    if (a.tagline) copy.appendChild(el('p', 'app-tagline', a.tagline));
    if (a.note) copy.appendChild(el('p', 'app-note', a.note));
    var actions = el('div', 'app-actions');
    var links = (Array.isArray(a.links) ? a.links : []).filter(function (l) { return l && l.label && safeUrl(l.url); });
    var stores = links.filter(function (l) { return l.kind !== 'web'; });
    var others = links.filter(function (l) { return l.kind === 'web'; });
    if (dev) {
      others.forEach(function (l, i) { actions.appendChild(linkButton(l, i === 0)); });
      actions.appendChild(el('span', 'dev-badge', 'Under development'));
      actions.appendChild(el('span', 'dev-text', others.length ? 'Not in the stores yet. Play in your browser.' : 'Not in the stores yet.'));
    } else {
      stores.concat(others).forEach(function (l) {
        actions.appendChild(linkButton(l, stores[0] === l));
      });
    }
    if (actions.childNodes.length) copy.appendChild(actions);

    var iconSrc = imageUrl(a.icon_path);
    var headNodes = [];
    if (iconSrc) {
      if (a.icon_crop) {
        var span = el('span', 'app-icon app-icon--crop');
        span.appendChild(img(iconSrc, '', null, 256));
        headNodes.push(span);
      } else {
        headNodes.push(img(iconSrc, '', 'app-icon', 256));
      }
    }
    headNodes.push(copy);
    if (head) head.replaceChildren.apply(head, headNodes);

    // Screenshots.
    var list = Array.isArray(a.screenshots) ? a.screenshots.filter(function (s) { return s && s.path; }) : [];
    if (shots) {
      var ul = shots.querySelector('ul.shots');
      if (!list.length) shots.hidden = true;
      else if (ul) {
        shots.hidden = false;
        ul.replaceChildren.apply(ul, list.map(function (s) {
          var alt = a.name + (s.caption ? ': ' + s.caption : '');
          var url = imageUrl(s.path);
          var li = el('li');
          var btn = attrs(el('button', 'shot'), { type: 'button', 'data-full': url, 'data-alt': alt, 'aria-label': 'View larger: ' + alt });
          btn.appendChild(img(url, alt, null, 0, 0, true));
          li.appendChild(btn);
          return li;
        }));
      }
    }

    // About.
    if (about) {
      var nodes = [attrs(el('h2', 'section-title', 'About ' + a.name), { id: 'about-title' })];
      paragraphs.forEach(function (p) { nodes.push(el('p', null, p)); });
      var back = el('p', 'app-back');
      back.appendChild(attrs(el('a', null, '\u2190 Back to all our work'), { href: '/#portfolio' }));
      nodes.push(back);
      about.replaceChildren.apply(about, nodes);
    }
    main.removeAttribute('data-state');
  }

  function renderNotFound() {
    var main = document.getElementById('app');
    if (!main) return;
    document.title = 'Not found \u00b7 Abrak Studio';
    if (!document.head.querySelector('meta[name="robots"]')) {
      document.head.appendChild(attrs(document.createElement('meta'), { name: 'robots', content: 'noindex' }));
    }
    var box = el('section', 'app-about');
    box.style.paddingTop = '80px';
    box.appendChild(el('h1', 'section-title', 'We could not find that app'));
    box.appendChild(el('p', null, 'It may have moved, or it is not public yet.'));
    var back = el('p', 'app-back');
    back.appendChild(attrs(el('a', null, '\u2190 Back to all our work'), { href: '/#portfolio' }));
    box.appendChild(back);
    main.replaceChildren(box);
    main.removeAttribute('data-state');
  }

  // ----- run --------------------------------------------------------------
  var rendered = false;
  function apply(apps, fromNetwork) {
    if (homeList) {
      if (apps.length) { renderCards(apps); rendered = true; }
      return;
    }
    var app = apps.filter(function (a) { return a.slug === slug; })[0];
    if (app) { renderAppPage(app); rendered = true; }
    else if (fromNetwork && apps.length) {
      var main = document.getElementById('app');
      // Local preview can keep a static page that is not in the database yet.
      if (localPreview && main && main.getAttribute('data-state') !== 'loading') { rendered = true; return; }
      renderNotFound(); // gone or hidden: do not keep showing the stale static page
    }
  }

  var cached = readCache();
  if (cached) apply(cached, false);
  fetchApps().then(function (rows) { apply(rows, true); }).catch(function () {
    // Keep whatever is already on the page (static fallback or cached render).
    var main = document.getElementById('app');
    if (isAppPage && !rendered && main && main.getAttribute('data-state') === 'loading') {
      main.querySelector('.app-about') && (main.querySelector('.app-about').textContent = 'We could not load this page. Please try again in a moment.');
      main.removeAttribute('data-state');
    }
  });
})();

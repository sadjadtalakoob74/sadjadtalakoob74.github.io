// Abrak Studio admin console: support inbox, quick replies, FCM push, account.
// Static SPA: Supabase Auth + RLS (admins only) + Realtime + Firebase Cloud Messaging.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js';
import { getMessaging, getToken, deleteToken, isSupported } from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging.js';
import { renderPortfolio, loadAppNames } from './portfolio.js?v=ads12';
import { renderServices } from './services.js?v=svc2';
import { renderContent } from './content.js?v=sec1';
import { renderAds } from './ads.js?v=ads15';
import { renderPay } from './pay.js?v=pay2';
import { renderAi } from './ai.js?v=ai2';
import { mascotLoader } from './loader.js?v=ads6';

const cfg = window.ABRAK_CONFIG;
const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'abrak-console-auth' },
});
const app = document.getElementById('app');

const state = {
  user: null, profile: null,
  tickets: [], quick: [], selectedId: null, thread: [],
  filter: { status: 'active', q: '', unread: false },
  channel: null,
};
const STATUSES = ['open', 'pending', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const TOPICS = { general: 'General', 'app-support': 'App support', bug: 'Bug', feedback: 'Feedback', partnership: 'Partnership', press: 'Press', other: 'Other' };

// ---------- tiny DOM helpers ------------------------------------------------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const fmtTime = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function ago(iso) {
  const s = Math.max(1, (Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
}
function toast(title, body, onClick) {
  const t = h('div', { class: 'toast' }, h('b', {}, title), body || '');
  t.addEventListener('click', () => { onClick && onClick(); t.remove(); });
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 7000);
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------- auth ------------------------------------------------------------
function renderLogin(message) {
  stopRealtime();
  const err = h('p', { class: 'err', role: 'alert' }, message || '');
  const btn = h('button', { class: 'btn btn-gold', type: 'submit' }, 'Sign in');
  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true; btn.textContent = 'Signing in…';
    const { error } = await sb.auth.signInWithPassword({
      email: form.email.value.trim(), password: form.password.value,
    });
    btn.disabled = false; btn.textContent = 'Sign in';
    if (error) err.textContent = error.message === 'Invalid login credentials'
      ? 'Wrong email or password.' : error.message;
  } },
    h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'),
      h('input', { id: 'email', name: 'email', type: 'email', autocomplete: 'username', required: true })),
    h('div', { class: 'field' }, h('label', { for: 'password' }, 'Password'),
      h('input', { id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    err, btn);
  app.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'login-card' },
    h('img', { src: '/assets/img/abrak-mark.png', alt: '' }),
    h('h1', {}, 'Abrak Studio console'), h('p', {}, 'Sign in to manage support tickets.'), form)));
  form.email.focus();
}

async function boot(session) {
  if (!session) { renderLogin(); return; }
  state.user = session.user;
  // After signing in; on a page load the same screen is already up from index.html.
  if (!app.querySelector('.loader--full')) app.replaceChildren(mascotLoader('Opening the console…', { full: true }));
  const { data: profile } = await sb.from('admin_profiles').select('*').eq('user_id', session.user.id).maybeSingle();
  if (!profile) {
    await sb.auth.signOut();
    renderLogin('This account does not have admin access.');
    return;
  }
  state.profile = profile;
  // Don't count the admin's own browsing in analytics (can be switched off on the Analytics page).
  if (localStorage.getItem('abrak_no_track') === null) localStorage.setItem('abrak_no_track', '1');
  const [quick] = await Promise.all([loadQuick(), loadTickets()]);
  void quick;
  startRealtime();
  autoRefreshPushToken();
  renderShell();
  route();
}

// ---------- data ------------------------------------------------------------
async function loadTickets() {
  const { data, error } = await sb.from('support_tickets').select('*')
    .order('last_message_at', { ascending: false }).limit(400);
  if (error) { toast('Could not load tickets', error.message); return; }
  state.tickets = data;
}
async function loadQuick() {
  const { data } = await sb.from('support_quick_responses').select('*').order('sort_order').order('created_at');
  state.quick = data || [];
}
async function loadThread(id) {
  const { data } = await sb.from('support_messages').select('*').eq('ticket_id', id).order('created_at');
  if (state.selectedId === id) state.thread = data || [];
}
const unreadCount = () => state.tickets.filter((t) => t.admin_unread).length;

// ---------- local desktop alerts (work in any browser, console tab must be open) ----
const LOCAL_KEY = 'abrak_local_alerts';
const localAlertsOn = () => localStorage.getItem(LOCAL_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted';
function desktopAlert(title, body, hash) {
  if (!localAlertsOn()) return;
  try {
    const n = new Notification(title, { body, icon: '/favicon-192.png', tag: hash || 'abrak' });
    n.onclick = () => { window.focus(); if (hash) location.hash = hash; n.close(); };
  } catch (e) { console.warn('desktop alert failed', e); }
}

// ---------- realtime --------------------------------------------------------
function stopRealtime() { if (state.channel) { sb.removeChannel(state.channel); state.channel = null; } }
function startRealtime() {
  stopRealtime();
  const refresh = debounce(async () => {
    await loadTickets();
    updateBadge();
    if (document.getElementById('ticket-list')) renderList();
    if (state.selectedId) { await loadThread(state.selectedId); renderThread(); renderHeadControls(); }
  }, 250);
  state.channel = sb.channel('console')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, (p) => {
      if (p.eventType === 'INSERT') {
        toast('New ticket', `${p.new.name}: ${p.new.subject}`, () => (location.hash = `#/ticket/${p.new.id}`));
        desktopAlert('New ticket · ' + p.new.name, p.new.subject, `#/ticket/${p.new.id}`);
      }
      refresh();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages' }, (p) => {
      if (p.new.author_type === 'visitor' && p.new.ticket_id !== state.selectedId) {
        const t = state.tickets.find((x) => x.id === p.new.ticket_id);
        if (t) {
          toast('New reply · ' + t.name, p.new.body.slice(0, 90), () => (location.hash = `#/ticket/${t.id}`));
          desktopAlert('New reply · ' + t.name, p.new.body.slice(0, 120), `#/ticket/${t.id}`);
        }
      }
      refresh();
    })
    .subscribe();
}

// ---------- shell + routing -------------------------------------------------
function renderShell() {
  const link = (href, label, key) => h('a', { href, 'data-key': key }, label);
  const badge = h('span', { class: 'badge', id: 'unread-badge', hidden: true });
  const inboxLink = link('#/', 'Inbox', 'inbox');
  inboxLink.append(badge);
  app.replaceChildren(h('div', { class: 'shell' },
    h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, h('img', { src: '/assets/img/abrak-mark.png', alt: '' }), 'Abrak console'),
      h('nav', { 'aria-label': 'Console' }, inboxLink, link('#/portfolio', 'Portfolio', 'portfolio'), link('#/services', 'Services', 'services'), link('#/ads', 'Ads', 'ads'), link('#/pay', 'Pay', 'pay'), link('#/ai', 'AI', 'ai'), link('#/content', 'Landing page', 'content'), link('#/analytics', 'Analytics', 'analytics'), link('#/quick', 'Quick replies', 'quick'),
        link('#/notifications', 'Notifications', 'notifications'), link('#/account', 'Account', 'account')),
      h('div', { class: 'spacer' }),
      h('span', { class: 'who' }, `${state.profile.email} · ${state.profile.role}`),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => sb.auth.signOut() }, 'Sign out')),
    h('main', { id: 'view', style: 'flex:1;min-height:0;display:flex;flex-direction:column' })));
  updateBadge();
}
function updateBadge() {
  const b = document.getElementById('unread-badge');
  if (!b) return;
  const n = unreadCount();
  b.hidden = !n; b.textContent = n;
  document.title = (n ? `(${n}) ` : '') + 'Console · Abrak Studio';
}
function setActive(key) {
  document.querySelectorAll('.topbar nav a').forEach((a) => {
    if (a.dataset.key === key) {
      a.setAttribute('aria-current', 'page');
      a.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    } else {
      a.removeAttribute('aria-current');
    }
  });
}
async function route() {
  if (!state.user || !document.getElementById('view')) return;
  const hash = location.hash.replace(/^#/, '') || '/';
  const view = document.getElementById('view');
  const ticket = hash.match(/^\/ticket\/([0-9a-f-]{36})$/);
  if (ticket) { state.selectedId = ticket[1]; setActive('inbox'); await renderInbox(view); return; }
  state.selectedId = null;
  const portfolio = hash.match(/^\/portfolio(?:\/(new|[0-9a-f-]{36}))?$/);
  if (portfolio) {
    setActive('portfolio');
    renderPortfolio(view, { sb, h, toast, cfg }, portfolio[1]);
    return;
  }
  const services = hash.match(/^\/services(?:\/(new|[0-9a-f-]{36}))?$/);
  if (services) {
    setActive('services');
    renderServices(view, { sb, h, toast, cfg }, services[1]);
    return;
  }
  if (hash === '/content') {
    setActive('content');
    renderContent(view, { sb, h, toast, userId: state.user.id });
    return;
  }
  if (hash === '/ads') {
    setActive('ads');
    renderAds(view, { sb, h, toast, cfg });
    return;
  }
  if (hash === '/pay') {
    setActive('pay');
    renderPay(view, { sb, h, toast, cfg });
    return;
  }
  if (hash === '/ai') {
    setActive('ai');
    renderAi(view, { sb, h, toast, cfg });
    return;
  }
  if (hash === '/analytics') { setActive('analytics'); renderAnalytics(view); }
  else if (hash === '/quick') { setActive('quick'); renderQuick(view); }
  else if (hash === '/notifications') { setActive('notifications'); renderNotifications(view); }
  else if (hash === '/account') { setActive('account'); renderAccount(view); }
  else { setActive('inbox'); await renderInbox(view); }
}
window.addEventListener('hashchange', route);
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'open') location.href = e.data.url;
});

// ---------- inbox -----------------------------------------------------------
async function renderInbox(view) {
  const hasTicket = !!state.selectedId;
  if (!document.getElementById('ticket-list')) {
    const status = h('select', { id: 'f-status', onchange: (e) => { state.filter.status = e.target.value; renderList(); } },
      ...[['active', 'Active (open + replied)'], ['all', 'All'], ...STATUSES.map((s) => [s, s[0].toUpperCase() + s.slice(1)])]
        .map(([v, l]) => h('option', { value: v, selected: v === state.filter.status }, l)));
    const search = h('input', { type: 'search', placeholder: 'Search name, email, code…', value: state.filter.q,
      oninput: (e) => { state.filter.q = e.target.value; renderList(); } });
    const unread = h('label', { style: 'display:flex;gap:6px;align-items:center;margin:0;white-space:nowrap;cursor:pointer' },
      h('input', { type: 'checkbox', style: 'width:auto', checked: state.filter.unread,
        onchange: (e) => { state.filter.unread = e.target.checked; renderList(); } }), 'Unread');
    view.replaceChildren(
      h('div', { class: 'inbox' + (hasTicket ? ' has-ticket' : ''), id: 'inbox' },
        h('section', { class: 'list-pane' },
          h('div', { class: 'filters' }, search, h('div', { class: 'row' }, status, unread)),
          h('div', { class: 'tickets', id: 'ticket-list' })),
        h('section', { class: 'detail-pane', id: 'detail' })));
    passwordBanner(view);
  }
  document.getElementById('inbox').classList.toggle('has-ticket', hasTicket);
  renderList();
  await renderDetail();
}
function passwordBanner(view) {
  if (state.user.user_metadata?.password_changed) return;
  if (localStorage.getItem('abrak_pw_banner_dismissed') === '1') return;
  const bar = h('div', {
    style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;background:#4a3a14;color:#F5BD58;padding:8px 18px;font-weight:700;font-size:14px',
  },
    h('span', {}, 'You are still using the default password. ', h('a', { href: '#/account', style: 'color:inherit' }, 'Change it now'), '.'),
    h('button', {
      type: 'button',
      'aria-label': 'Dismiss password notice',
      style: 'background:none;border:0;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:2px 6px;opacity:.85',
      onclick: () => { localStorage.setItem('abrak_pw_banner_dismissed', '1'); bar.remove(); },
    }, '×'));
  view.prepend(bar);
}
function filtered() {
  const { status, q, unread } = state.filter;
  const needle = q.trim().toLowerCase();
  return state.tickets.filter((t) =>
    (status === 'all' || (status === 'active' ? ['open', 'pending'].includes(t.status) : t.status === status)) &&
    (!unread || t.admin_unread) &&
    (!needle || [t.name, t.email, t.subject, t.code].some((v) => v.toLowerCase().includes(needle))));
}
function renderList() {
  const box = document.getElementById('ticket-list');
  if (!box) return;
  const items = filtered();
  box.replaceChildren(...(items.length ? items.map((t) =>
    h('button', { class: `t-item${t.admin_unread ? ' unread' : ''}${t.id === state.selectedId ? ' active' : ''}`,
      onclick: () => (location.hash = `#/ticket/${t.id}`) },
      h('div', { class: 't-top' }, h('span', { class: 't-name' }, t.name), h('span', { class: 't-time' }, ago(t.last_message_at))),
      h('div', { class: 't-subject' }, t.subject),
      h('div', { class: 't-meta' }, h('span', { class: 'pill', 'data-v': t.status }, t.status),
        t.priority !== 'normal' && h('span', { class: 'pill', 'data-v': t.priority }, t.priority),
        h('span', {}, TOPICS[t.topic] || t.topic), h('span', {}, t.code)))) :
    [h('div', { class: 'empty' }, state.tickets.length ? 'No tickets match these filters.' : 'No tickets yet. They will appear here the moment someone says hello. ☁️')]));
  updateBadge();
}

async function renderDetail() {
  const pane = document.getElementById('detail');
  if (!pane) return;
  const t = state.tickets.find((x) => x.id === state.selectedId);
  if (!state.selectedId) { pane.replaceChildren(h('div', { class: 'placeholder' }, 'Select a ticket to read and reply.')); return; }
  if (!t) { pane.replaceChildren(h('div', { class: 'placeholder' }, 'Ticket not found.')); return; }

  pane.replaceChildren(h('div', { class: 'placeholder' }, mascotLoader('Loading conversation…')));
  await loadThread(t.id);
  if (state.selectedId !== t.id) return; // another ticket was opened while loading
  if (t.admin_unread) {
    t.admin_unread = false;
    sb.from('support_tickets').update({ admin_unread: false }).eq('id', t.id).then(() => { updateBadge(); renderList(); });
  }

  const quickSel = h('select', { id: 'quick-sel', 'aria-label': 'Insert a quick reply' },
    h('option', { value: '' }, 'Insert quick reply…'),
    ...state.quick.map((q) => h('option', { value: q.id }, q.title)));
  const text = h('textarea', { id: 'reply', placeholder: 'Write a reply…  (Ctrl/⌘ + Enter to send)', maxlength: 5000 });
  const err = h('p', { class: 'err' });
  quickSel.addEventListener('change', () => {
    const q = state.quick.find((x) => x.id === quickSel.value);
    if (q) { text.value = text.value ? text.value + '\n\n' + q.body : q.body; text.focus(); }
    quickSel.value = '';
  });
  const send = h('button', { class: 'btn btn-gold', id: 'send', onclick: sendReply }, 'Send reply');
  text.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') sendReply(); });

  async function sendReply() {
    const body = text.value.trim();
    err.textContent = '';
    if (!body) { err.textContent = 'Write a message first.'; return; }
    send.disabled = true;
    const { error } = await sb.from('support_messages').insert({
      ticket_id: t.id, author_type: 'admin', author_id: state.user.id,
      author_name: state.profile.display_name || state.profile.email, body,
    });
    send.disabled = false;
    if (error) { err.textContent = error.message; return; }
    text.value = '';
    await loadTickets(); await loadThread(t.id); renderThread(); renderHeadControls(); renderList();
  }

  pane.replaceChildren(
    h('div', { class: 'd-head', id: 'd-head' }),
    h('div', { class: 'thread', id: 'thread', 'aria-live': 'polite' }),
    h('div', { class: 'composer' }, text, err,
      h('div', { class: 'row' }, quickSel, h('a', { id: 'mailto', class: 'btn btn-ghost', target: '_blank', rel: 'noopener' }, 'Reply by email'), send)));
  renderHeadControls();
  renderThread();
  if (matchMedia('(min-width: 821px)').matches) text.focus();
}
function renderHeadControls() {
  const head = document.getElementById('d-head');
  const t = state.tickets.find((x) => x.id === state.selectedId);
  if (!head || !t) return;
  const sel = (id, label, opts, val, field) => h('div', {}, h('label', { for: id }, label),
    h('select', { id, onchange: async (e) => {
      const { error } = await sb.from('support_tickets').update({ [field]: e.target.value }).eq('id', t.id);
      if (error) toast('Update failed', error.message); else { t[field] = e.target.value; renderList(); }
    } }, ...opts.map((o) => h('option', { value: o, selected: o === val }, o[0].toUpperCase() + o.slice(1)))));
  head.replaceChildren(
    h('button', { class: 'btn btn-ghost btn-sm back', onclick: () => (location.hash = '#/'), style: 'justify-self:start' }, '← Inbox'),
    h('h2', {}, t.subject),
    h('div', { class: 'd-sub' }, h('span', {}, t.name), h('a', { href: `mailto:${t.email}` }, t.email),
      h('span', {}, TOPICS[t.topic] || t.topic), h('span', {}, t.code), h('span', {}, 'Opened ' + fmtTime(t.created_at))),
    h('div', { class: 'd-controls' }, sel('c-status', 'Status', STATUSES, t.status, 'status'),
      sel('c-priority', 'Priority', PRIORITIES, t.priority, 'priority'),
      t.status !== 'resolved' && t.status !== 'closed' && h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => {
        await sb.from('support_tickets').update({ status: 'resolved' }).eq('id', t.id);
        t.status = 'resolved'; renderHeadControls(); renderList();
      } }, '✓ Mark resolved')));
  const last = [...state.thread].reverse().find((m) => m.author_type === 'visitor');
  const mail = document.getElementById('mailto');
  if (mail) {
    const reply = document.getElementById('reply');
    const set = () => {
      const body = (reply?.value || '') + `\n\n— Abrak Studio\n(Ticket ${t.code})` +
        (last ? `\n\n> ${last.body.split('\n').join('\n> ')}` : '');
      mail.href = `mailto:${t.email}?subject=${encodeURIComponent(`Re: ${t.subject} [${t.code}]`)}&body=${encodeURIComponent(body)}`;
    };
    set(); reply?.addEventListener('input', set);
  }
}
function renderThread() {
  const box = document.getElementById('thread');
  if (!box) return;
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.replaceChildren(...state.thread.map((m) =>
    h('div', { class: 'bubble' + (m.author_type === 'admin' ? ' admin' : '') },
      h('div', { class: 'meta' }, `${m.author_name || m.author_type} · ${fmtTime(m.created_at)}`),
      h('div', { class: 'body' }, m.body))));
  if (atBottom || !box.dataset.init) { box.scrollTop = box.scrollHeight; box.dataset.init = '1'; }
}

// ---------- quick replies ---------------------------------------------------
function renderQuick(view) {
  const list = h('div', { class: 'qr' });
  const draw = () => list.replaceChildren(...state.quick.map(qrItem), newItem());
  function qrItem(q) {
    const title = h('input', { type: 'text', value: q.title, maxlength: 80, 'aria-label': 'Title' });
    const body = h('textarea', { maxlength: 2000, 'aria-label': 'Body' }); body.value = q.body;
    const msg = h('p', { class: 'err' });
    return h('div', { class: 'qr-item' }, title, body, msg, h('div', { class: 'actions', style: 'display:flex;gap:8px' },
      h('button', { class: 'btn btn-sm btn-gold', onclick: async () => {
        const { error } = await sb.from('support_quick_responses').update({ title: title.value.trim(), body: body.value.trim() }).eq('id', q.id);
        if (error) msg.textContent = error.message; else { toast('Saved', title.value); await loadQuick(); }
      } }, 'Save'),
      h('button', { class: 'btn btn-sm btn-danger', onclick: async () => {
        if (!confirm(`Delete "${q.title}"?`)) return;
        await sb.from('support_quick_responses').delete().eq('id', q.id); await loadQuick(); draw();
      } }, 'Delete')));
  }
  function newItem() {
    const title = h('input', { type: 'text', placeholder: 'New quick reply title', maxlength: 80 });
    const body = h('textarea', { placeholder: 'Message text…', maxlength: 2000 });
    const msg = h('p', { class: 'err' });
    return h('div', { class: 'qr-item', style: 'border-style:dashed' }, title, body, msg,
      h('div', {}, h('button', { class: 'btn btn-sm btn-gold', onclick: async () => {
        if (!title.value.trim() || !body.value.trim()) { msg.textContent = 'Add a title and a message.'; return; }
        const { error } = await sb.from('support_quick_responses').insert({
          title: title.value.trim(), body: body.value.trim(), sort_order: (state.quick.length + 1) * 10 });
        if (error) msg.textContent = error.message; else { await loadQuick(); draw(); }
      } }, '+ Add')));
  }
  draw();
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' },
    h('div', { class: 'card' }, h('h3', {}, 'Quick replies'),
      h('p', {}, 'Canned answers you can drop into any ticket reply from the “Insert quick reply” menu.'), list))));
}

// ---------- push notifications (FCM) ---------------------------------------
const TOKEN_KEY = 'abrak_fcm_token';
let messagingPromise;
function getMsg() {
  messagingPromise ||= isSupported().then((ok) => ok ? getMessaging(initializeApp(cfg.firebase)) : null);
  return messagingPromise;
}
async function registerPush() {
  const messaging = await getMsg();
  if (!messaging) throw new Error('This browser does not support web push.');
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') throw new Error('Notifications are blocked. Allow them in the browser’s site settings and try again.');
  const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  await navigator.serviceWorker.ready;
  let token;
  try {
    token = await getToken(messaging, { serviceWorkerRegistration: reg, vapidKey: cfg.vapidKey || undefined });
  } catch (err) {
    if (/push service not available|AbortError/i.test(`${err?.name} ${err?.message}`)) {
      throw new Error('This browser has no push service, so it cannot receive background push. ' +
        'Cursor’s built-in browser, Brave (with Google push off) and some Chromium builds can’t. ' +
        'Open the console in Chrome, Edge or Firefox for push, or turn on “alerts while the console is open” below.');
    }
    throw err;
  }
  if (!token) throw new Error('Firebase did not return a token.');
  const { error } = await sb.rpc('register_device_token', { p_token: token, p_platform: 'web', p_user_agent: navigator.userAgent });
  if (error) throw error;
  localStorage.setItem(TOKEN_KEY, token);
  return token;
}
async function autoRefreshPushToken() {
  try { if ('Notification' in window && Notification.permission === 'granted' && localStorage.getItem(TOKEN_KEY)) await registerPush(); }
  catch (e) { console.warn('push refresh failed', e); }
}
async function disablePush() {
  const messaging = await getMsg();
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) await sb.from('device_tokens').delete().eq('token', token);
  if (messaging) await deleteToken(messaging).catch(() => {});
  localStorage.removeItem(TOKEN_KEY);
}
async function renderNotifications(view) {
  const status = h('div', { class: 'status-line' });
  const msg = h('p', { class: 'err' });
  const info = h('p', {});
  async function refresh() {
    const supported = 'Notification' in window && 'serviceWorker' in navigator && (await getMsg());
    const { count } = await sb.from('device_tokens').select('id', { count: 'exact', head: true });
    const here = !!localStorage.getItem(TOKEN_KEY) && Notification.permission === 'granted';
    const [cls, text] = !supported ? ['bad', 'This browser does not support web push.']
      : Notification.permission === 'denied' ? ['bad', 'Notifications are blocked for this site in your browser settings.']
      : here ? ['ok', 'Notifications are ON for this device.']
      : ['warn', 'Notifications are OFF for this device.'];
    status.replaceChildren(h('span', { class: 'dot ' + cls }), text);
    info.textContent = `${count ?? 0} device${count === 1 ? '' : 's'} registered for your account.`;
    enable.hidden = here; off.hidden = !here; test.disabled = !count;
  }
  const enable = h('button', { class: 'btn btn-gold', onclick: async (e) => {
    msg.textContent = ''; e.target.disabled = true;
    try { await registerPush(); toast('Notifications enabled', 'This device will get new-ticket alerts.'); }
    catch (err) { msg.textContent = err.message || String(err); }
    e.target.disabled = false; refresh();
  } }, 'Enable notifications on this device');
  const off = h('button', { class: 'btn btn-ghost', onclick: async () => { await disablePush(); refresh(); } }, 'Turn off for this device');
  const test = h('button', { class: 'btn', onclick: async (e) => {
    msg.textContent = ''; e.target.disabled = true;
    const { data, error } = await sb.functions.invoke('send-test-push', { body: {} });
    e.target.disabled = false;
    if (error) { msg.textContent = 'Test failed: ' + (error.message || error); return; }
    if (!data.configured) msg.textContent = 'FCM is not configured on the server yet: the Firebase service-account key is missing (Supabase secret FIREBASE_SERVICE_ACCOUNT_JSON).';
    else if (data.error) msg.textContent = 'Server error: ' + data.error;
    else if (!data.sent) msg.textContent = 'No notification was delivered. Enable notifications on this device first.';
    else toast('Test sent', `Delivered to ${data.sent} device${data.sent === 1 ? '' : 's'}.`);
    refresh();
  } }, 'Send test notification');
  // Fallback that needs no push service: desktop alerts while this console tab is open.
  const localStatus = h('div', { class: 'status-line' });
  const localMsg = h('p', { class: 'err' });
  const refreshLocal = () => {
    const on = localAlertsOn();
    const blocked = 'Notification' in window && Notification.permission === 'denied';
    localStatus.replaceChildren(h('span', { class: 'dot ' + (on ? 'ok' : blocked ? 'bad' : 'warn') }),
      on ? 'Desktop alerts are ON (while this console tab is open).'
        : blocked ? 'Notifications are blocked for this site in your browser settings.'
        : 'Desktop alerts are OFF.');
    localOn.hidden = on; localOff.hidden = !on; localTest.hidden = !on;
  };
  const localOn = h('button', { class: 'btn btn-gold', onclick: async () => {
    localMsg.textContent = '';
    if (!('Notification' in window)) { localMsg.textContent = 'This browser does not support notifications.'; return; }
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') { localMsg.textContent = 'Notifications are blocked. Allow them in the browser’s site settings.'; refreshLocal(); return; }
    localStorage.setItem(LOCAL_KEY, '1'); refreshLocal();
    desktopAlert('Abrak console', 'Desktop alerts are on. You will see new tickets here.', '#/');
  } }, 'Turn on alerts while console is open');
  const localOff = h('button', { class: 'btn btn-ghost', onclick: () => { localStorage.removeItem(LOCAL_KEY); refreshLocal(); } }, 'Turn off');
  const localTest = h('button', { class: 'btn', onclick: () => desktopAlert('Abrak console · test', 'This is how new tickets will appear. ☁️', '#/') }, 'Show test alert');
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' },
    h('div', { class: 'card' }, h('h3', {}, 'Push notifications (FCM)'),
      h('p', {}, 'Get an instant alert on this device whenever someone sends a new ticket or replies to one. Works even when the console is closed (browser must be running). Needs a browser with a push service: Chrome, Edge or Firefox.'),
      status, info, h('div', { class: 'actions' }, enable, off, test), msg),
    h('div', { class: 'card' }, h('h3', {}, 'Alerts while the console is open'),
      h('p', {}, 'Works in any browser, including Cursor’s built-in one: a desktop notification appears for each new ticket or reply while this console tab is open.'),
      localStatus, h('div', { class: 'actions' }, localOn, localOff, localTest), localMsg))));
  refreshLocal();
  refresh();
}

// ---------- analytics -------------------------------------------------------
const APP_NAMES = {
  mytasks: 'MyTasks', tiggylucky: 'TiggyLucky', winterhollow: 'Winterhollow', harmonia: 'Harmonia',
  torch: 'Torch of Knowledge', 'riddle-diary': 'Riddle Diary', 'aura-daily': 'Aura Daily', withus: 'WithUs',
};
const FIREBASE_ANALYTICS_URL = 'https://console.firebase.google.com/project/abrak-studio-site/analytics';
let anDays = 30;
const num = (n) => Number(n || 0).toLocaleString();
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
function deltaNode(cur, prev) {
  if (!prev) return h('span', { class: 'delta' }, cur ? 'new' : '—');
  const d = Math.round(((cur - prev) / prev) * 100);
  return h('span', { class: 'delta ' + (d >= 0 ? 'up' : 'down') }, `${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}% vs previous`);
}
function svgEl(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}
function dailyChart(daily) {
  const W = 760, H = 170, pad = { l: 34, r: 8, t: 10, b: 22 };
  const max = Math.max(1, ...daily.map((d) => Math.max(d.views, d.visitors)));
  const bw = (W - pad.l - pad.r) / Math.max(daily.length, 1);
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Daily page views and visitors' });
  [0, 0.5, 1].forEach((f) => {
    const gy = y(max * f);
    svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: gy, y2: gy, class: 'grid' }));
    const t = svgEl('text', { x: pad.l - 6, y: gy + 4, class: 'axis', 'text-anchor': 'end' }); t.textContent = Math.round(max * f); svg.append(t);
  });
  daily.forEach((d, i) => {
    const bar = svgEl('rect', { x: pad.l + i * bw + bw * 0.15, width: Math.max(bw * 0.7, 1), y: y(d.views), height: H - pad.b - y(d.views), rx: 2, class: 'bar' });
    const tip = svgEl('title'); tip.textContent = `${d.day}: ${d.views} views, ${d.visitors} visitors, ${d.clicks} clicks`; bar.append(tip);
    svg.append(bar);
    if (daily.length <= 14 || i % Math.ceil(daily.length / 8) === 0) {
      const lx = svgEl('text', { x: pad.l + i * bw + bw / 2, y: H - 6, class: 'axis', 'text-anchor': 'middle' });
      lx.textContent = d.day.slice(5); svg.append(lx);
    }
  });
  svg.append(svgEl('polyline', { class: 'line', points: daily.map((d, i) => `${pad.l + i * bw + bw / 2},${y(d.visitors)}`).join(' ') }));
  return svg;
}
function dataTable(headers, rows, empty) {
  if (!rows.length) return h('p', { class: 'muted' }, empty || 'No data yet.');
  return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, headers.map((x, i) => h('th', { class: i ? 'n' : '' }, x)))),
    h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { class: i ? 'n' : '' }, c)))))));
}
const bar = (v, max) => h('span', { class: 'mini' }, h('i', { style: `width:${max ? Math.max(3, (v / max) * 100) : 0}%` }), num(v));

async function renderAnalytics(view) {
  view.replaceChildren(h('div', { class: 'page' }, mascotLoader('Loading analytics…')));
  // Project names come from the portfolio manager (falls back to the built-in list).
  const names = await loadAppNames(sb);
  if (names) { for (const k of Object.keys(APP_NAMES)) delete APP_NAMES[k]; Object.assign(APP_NAMES, names); }
  if (location.hash !== '#/analytics') return; // navigated away while loading
  const content = h('div', { class: 'an-body' }, mascotLoader('Loading analytics…'));
  const err = h('p', { class: 'err' });
  const days = h('select', { 'aria-label': 'Date range', onchange: (e) => { anDays = Number(e.target.value); load(); } },
    ...[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([v, l]) => h('option', { value: v, selected: v === anDays }, l)));
  const excl = h('input', { type: 'checkbox', checked: localStorage.getItem('abrak_no_track') === '1', style: 'width:auto',
    onchange: (e) => { if (e.target.checked) localStorage.setItem('abrak_no_track', '1'); else localStorage.setItem('abrak_no_track', '0'); } });
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner wide' },
    h('div', { class: 'an-head' },
      h('div', {}, h('h2', { style: 'margin:0 0 4px' }, 'Analytics'),
        h('p', { class: 'muted', style: 'margin:0' }, 'Anonymous, first-party stats for the Abrak Studio website. No cookies, no IP addresses.')),
      h('div', { class: 'an-tools' }, days,
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => load() }, '↻ Refresh'),
        h('a', { class: 'btn btn-ghost btn-sm', href: FIREBASE_ANALYTICS_URL, target: '_blank', rel: 'noopener' }, 'Firebase Analytics ↗'))),
    h('label', { class: 'an-excl' }, excl, ' Exclude my own visits on this browser'),
    err, content)));

  async function load() {
    err.textContent = '';
    // Refresh / range change: keep the old numbers visible but dimmed.
    if (!content.querySelector('.loader')) content.classList.add('is-refreshing');
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const [{ data, error }, recent] = await Promise.all([
      sb.rpc('analytics_summary', { p_days: anDays, p_tz: tz }),
      sb.from('analytics_events').select('created_at,event_name,page_path,app_slug,link_label,device')
        .order('created_at', { ascending: false }).limit(25),
    ]);
    content.classList.remove('is-refreshing');
    if (error) { err.textContent = 'Could not load analytics: ' + error.message; content.replaceChildren(); return; }
    draw(data, recent.data || []);
  }

  function draw(d, recent) {
    const c = d.current, p = d.previous;
    const kpi = (label, value, sub) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, label), h('div', { class: 'kpi-value' }, num(value)), sub || '');
    const apps = Object.keys(APP_NAMES).map((slug) => ({ slug, views: 0, visitors: 0, card_clicks: 0, store_clicks: 0, screenshot_opens: 0, ...(d.apps.find((a) => a.slug === slug) || {}) }))
      .sort((a, b) => b.views - a.views || b.card_clicks - a.card_clicks);
    const maxViews = Math.max(1, ...apps.map((a) => a.views)), maxCard = Math.max(1, ...apps.map((a) => a.card_clicks));
    const maxLinks = Math.max(1, ...d.links.map((l) => l.clicks));
    const kindPill = (k) => h('span', { class: 'pill', 'data-v': k === 'store' ? 'open' : 'pending' }, k || 'link');
    const sectionOrder = ['portfolio', 'studio', 'contact'];
    const sections = sectionOrder.map((s) => [s, (d.sections.find((x) => x.section === s) || {}).sessions || 0]);
    const opened = d.funnel.opened, submitted = d.funnel.submitted;

    if (!c.page_views && !d.links.length) {
      content.replaceChildren(h('div', { class: 'card' }, h('h3', {}, 'No data yet'),
        h('p', {}, 'Visits to the website will appear here within seconds. (Your own visits from this browser are excluded while the box above is ticked.)')));
    } else content.replaceChildren(
      h('div', { class: 'kpis' },
        kpi('Page views', c.page_views, deltaNode(c.page_views, p.page_views)),
        kpi('Unique visitors', c.visitors, deltaNode(c.visitors, p.visitors)),
        kpi('Sessions', c.sessions),
        kpi('App card clicks', c.app_card_clicks, h('span', { class: 'delta' }, 'home → app page')),
        kpi('Store clicks', c.store_clicks, deltaNode(c.store_clicks, p.store_clicks)),
        kpi('Contact', c.support_submits, h('span', { class: 'delta' }, `${num(c.support_opens)} opened · ${pct(submitted, opened)} sent`))),
      h('div', { class: 'card' }, h('h3', {}, 'Page views per day'),
        h('p', { class: 'legend' }, h('span', { class: 'sw bar' }), 'Views ', h('span', { class: 'sw line' }), 'Visitors'), dailyChart(d.daily)),
      h('div', { class: 'card' }, h('h3', {}, 'Projects'),
        h('p', {}, 'Which projects people look at, and how many go on to a store. Store CTR = store clicks ÷ page views.'),
        dataTable(['Project', 'Card clicks', 'Page views', 'Visitors', 'Screenshots opened', 'Store clicks', 'Store CTR'],
          apps.map((a) => [APP_NAMES[a.slug], bar(a.card_clicks, maxCard), bar(a.views, maxViews), num(a.visitors), num(a.screenshot_opens), num(a.store_clicks), pct(a.store_clicks, a.views)]))),
      h('div', { class: 'card' }, h('h3', {}, 'Links clicked'),
        dataTable(['Link', 'Type', 'Project', 'Clicks', 'Visitors'],
          d.links.map((l) => [h('span', { title: l.url || '' }, l.label || l.url || '—'), kindPill(l.kind), l.app ? (APP_NAMES[l.app] || l.app) : '—', bar(l.clicks, maxLinks), num(l.visitors)]),
          'No link clicks yet.')),
      h('div', { class: 'grid2' },
        h('div', { class: 'card' }, h('h3', {}, 'Top pages'), dataTable(['Page', 'Views', 'Visitors'], d.pages.map((x) => [x.path, num(x.views), num(x.visitors)]))),
        h('div', { class: 'card' }, h('h3', {}, 'Where visitors come from'),
          dataTable(['Source', 'Sessions'], d.referrers.map((x) => [x.source, num(x.sessions)])),
          d.utm.length ? dataTable(['Campaign (utm)', 'Sessions'], d.utm.map((x) => [[x.source, x.medium, x.campaign].filter(Boolean).join(' / '), num(x.sessions)])) : '')),
      h('div', { class: 'grid2' },
        h('div', { class: 'card' }, h('h3', {}, 'Home page: how far people scroll'),
          dataTable(['Section reached', 'Sessions'], sections.map(([s, n]) => [s, num(n)])),
          h('p', { class: 'muted' }, `Contact dialog: ${num(opened)} sessions opened it, ${num(submitted)} sent a message (${pct(submitted, opened)}).`)),
        h('div', { class: 'card' }, h('h3', {}, 'Devices'), dataTable(['Device', 'Visitors'], d.devices.map((x) => [x.device, num(x.visitors)])),
          d.countries.length ? dataTable(['Country', 'Visitors'], d.countries.map((x) => [x.country, num(x.visitors)])) : '')),
      h('div', { class: 'card' }, h('h3', {}, 'Latest events'),
        dataTable(['When', 'Event', 'Page', 'Project', 'Detail', 'Device'],
          recent.map((r) => [fmtTime(r.created_at), r.event_name, r.page_path, r.app_slug ? (APP_NAMES[r.app_slug] || r.app_slug) : '—', r.link_label || '—', r.device || '—']))));
  }
  load();
}

// ---------- account ---------------------------------------------------------
function renderAccount(view) {
  const err = h('p', { class: 'err' });
  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    const a = form.p1.value, b = form.p2.value;
    if (a.length < 10) { err.textContent = 'Use at least 10 characters.'; return; }
    if (a !== b) { err.textContent = 'The two passwords do not match.'; return; }
    const { data, error } = await sb.auth.updateUser({ password: a, data: { password_changed: true } });
    if (error) { err.textContent = error.message; return; }
    state.user = data.user; form.reset(); toast('Password updated', 'Use it next time you sign in.');
  } },
    h('div', { class: 'field' }, h('label', { for: 'p1' }, 'New password'), h('input', { id: 'p1', name: 'p1', type: 'password', autocomplete: 'new-password' })),
    h('div', { class: 'field' }, h('label', { for: 'p2' }, 'Repeat new password'), h('input', { id: 'p2', name: 'p2', type: 'password', autocomplete: 'new-password' })),
    err, h('button', { class: 'btn btn-gold', type: 'submit' }, 'Change password'));
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' },
    h('div', { class: 'card' }, h('h3', {}, 'Account'), h('p', {}, `${state.profile.email} · role: ${state.profile.role}`)),
    h('div', { class: 'card' }, h('h3', {}, 'Change password'), form))));
}

// ---------- start -----------------------------------------------------------
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT') { state.user = null; renderLogin(); }
  else if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session) {
    if (!state.user || state.user.id !== session.user.id) setTimeout(() => boot(session), 0);
  } else if (event === 'INITIAL_SESSION') renderLogin();
});

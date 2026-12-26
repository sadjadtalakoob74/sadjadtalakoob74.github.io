// Landing-page editor for the Abrak console: edit the text and links of the home
// page (header, hero, portfolio intro, studio, contact, footer) with a live preview.
// Only fields that differ from the built-in text are stored, as a flat object in
// public.site_content (key = 'landing'); website/content.js applies them on the site.
//
// ctx = { sb, h, toast, userId } is passed in by console.js.

import { mascotLoader } from './loader.js?v=ads6';

const TABLE = 'site_content';
const DOC = 'landing';

// `default` must match the static text in website/index.html.
const GROUPS = [
  { title: 'Search and sharing', note: 'The page title and description shown in browser tabs, Google and link previews.', fields: [
    { key: 'seo.title', label: 'Page title', max: 70, default: 'Abrak Studio · Small cloud. Big ideas.' },
    { key: 'seo.description', label: 'Description', type: 'area', rows: 3, max: 300, default: 'Abrak Studio is an independent studio making useful, enjoyable apps and games. Little things, made with curiosity and built with care.' },
  ] },
  { title: 'Top navigation', fields: [
    { key: 'nav.work', label: '“Our work” link', max: 30, default: 'Our work' },
    { key: 'nav.services', label: '“Services” link', max: 30, default: 'Services' },
    { key: 'nav.studio', label: '“Studio” link', max: 30, default: 'Studio' },
    { key: 'nav.contact', label: '“Contact” link', max: 30, default: 'Contact' },
    { key: 'nav.cta', label: 'Button', max: 30, default: 'Say hello', hint: 'Opens the contact dialog.' },
  ] },
  { title: 'Hero (top of the page)', fields: [
    { key: 'hero.pill', label: 'Small label', max: 40, default: 'Independent studio' },
    { key: 'hero.title1', label: 'Headline, first line', max: 60, default: 'Small cloud.' },
    { key: 'hero.title2', label: 'Headline, second line (gold)', max: 60, default: 'Big ideas.' },
    { key: 'hero.lead', label: 'Intro text', type: 'area', rows: 3, max: 300, default: 'We make useful, enjoyable apps and games. Little things, made with curiosity and built with care.' },
    { key: 'hero.btn1.label', label: 'Main button text', max: 30, default: 'See our work' },
    { key: 'hero.btn1.url', label: 'Main button link', type: 'url', max: 300, default: '#portfolio', hint: 'An address (https://…), a page (/apps/mytasks/) or a section (#portfolio, #studio, #contact).' },
    { key: 'hero.btn2.label', label: 'Second button text', max: 30, default: 'Meet Abrak' },
    { key: 'hero.btn2.url', label: 'Second button link', type: 'url', max: 300, default: '#studio' },
  ] },
  { title: 'Portfolio intro', note: 'The apps themselves are managed in the Portfolio tab.', fields: [
    { key: 'portfolio.overline', label: 'Small label', max: 40, default: 'Portfolio' },
    { key: 'portfolio.title', label: 'Title', max: 80, default: 'Our little universe' },
    { key: 'portfolio.lead', label: 'Text', type: 'area', rows: 2, max: 240, default: 'Every project has its own look. All of them come from the same cloud.' },
  ] },
  { title: 'Services intro', note: 'The services themselves are managed in the Services tab.', fields: [
    { key: 'services.overline', label: 'Small label', max: 40, default: 'Services' },
    { key: 'services.title', label: 'Title', max: 80, default: 'Abrak Services' },
    { key: 'services.lead', label: 'Text', type: 'area', rows: 2, max: 240, default: 'Shared building blocks powering our apps — and ready for yours.' },
  ] },
  { title: 'The studio (about)', fields: [
    { key: 'studio.overline', label: 'Small label', max: 40, default: 'The studio' },
    { key: 'studio.title', label: 'Title', max: 100, default: 'Hi, I\'m Abrak. Nice to meet you.' },
    { key: 'studio.p1', label: 'First paragraph', type: 'area', rows: 4, max: 600, default: '*Abrak* (ابرک) is Persian for "small cloud". We\'re an independent studio, and we make apps and games the way we\'d want to use them: calm, clear and a little bit magical.', hint: 'Put *asterisks* around a word to make it italic.' },
    { key: 'studio.p2', label: 'Second paragraph', type: 'area', rows: 2, max: 400, default: 'No hurry, no noise. Just little things, made well.' },
    { key: 'studio.v1.lead', label: 'Value 1, bold word', max: 30, default: 'Curious.' },
    { key: 'studio.v1.text', label: 'Value 1, text', max: 160, default: 'We start with a question and follow it.' },
    { key: 'studio.v2.lead', label: 'Value 2, bold word', max: 30, default: 'Careful.' },
    { key: 'studio.v2.text', label: 'Value 2, text', max: 160, default: 'Small details matter to us. Maybe too much.' },
    { key: 'studio.v3.lead', label: 'Value 3, bold word', max: 30, default: 'Kind.' },
    { key: 'studio.v3.text', label: 'Value 3, text', max: 160, default: 'Friendly words, honest design, respect for your time.' },
    { key: 'studio.fa', label: 'Persian line', max: 120, default: 'ابرک کوچک، ایده‌های بزرگ', rtl: true },
  ] },
  { title: 'Contact', fields: [
    { key: 'contact.overline', label: 'Small label', max: 40, default: 'Contact' },
    { key: 'contact.title', label: 'Title', max: 100, default: 'What are you making today?' },
    { key: 'contact.text', label: 'Text', type: 'area', rows: 2, max: 300, default: 'Questions, ideas or just a hello. We read everything and reply kindly.' },
    { key: 'contact.btn1', label: 'Message button text', max: 40, default: 'Send us a message', hint: 'Opens the contact dialog.' },
    { key: 'contact.email', label: 'E-mail address', type: 'email', max: 120, default: 'abrakstudio@proton.me', hint: 'Shown on the second button and used for both e-mail links.' },
    { key: 'contact.linkedin.label', label: 'LinkedIn button text', max: 40, default: 'Follow us on LinkedIn' },
    { key: 'contact.linkedin.url', label: 'LinkedIn address', type: 'url', max: 300, default: 'https://www.linkedin.com/company/abrak-studio/', hint: 'Also used by the LinkedIn link in the footer.' },
  ] },
  { title: 'Footer', fields: [
    { key: 'footer.tagline', label: 'Tagline', max: 120, default: 'Made with curiosity. Built with care.' },
    { key: 'footer.linkedin.label', label: 'LinkedIn link text', max: 30, default: 'LinkedIn' },
    { key: 'footer.small', label: 'Small print', max: 160, default: '© {year} Abrak Studio · See you in the clouds ☁️', hint: '{year} becomes the current year.' },
  ] },
];
const FIELDS = GROUPS.flatMap((g) => g.fields);
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const isUrlOk = (u) => /^#[\w-]*$/.test(u) || /^\/(?!\/)\S*$/.test(u) || (() => { try { return new URL(u).protocol === 'https:'; } catch { return false; } })();

export async function renderContent(view, ctx) {
  const { sb, h, toast, userId } = ctx;
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' }, mascotLoader('Loading landing page…'))));

  const { data, error } = await sb.from(TABLE).select('value').eq('key', DOC).maybeSingle();
  if (error) {
    view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' },
      h('div', { class: 'card' }, h('h3', {}, 'Could not load the page content'), h('p', {}, error.message)))));
    return;
  }
  let saved = (data && data.value) || {};
  const values = Object.fromEntries(FIELDS.map((f) => [f.key, typeof saved[f.key] === 'string' && saved[f.key].trim() ? saved[f.key] : f.default]));
  const BUILTIN_SECTIONS = [
    { id: 'portfolio', label: 'Portfolio (Our little universe)' },
    { id: 'services', label: 'Abrak Services' },
    { id: 'studio', label: 'The studio (about)' },
    { id: 'contact', label: 'Contact' },
  ];
  let hiddenSections = new Set(Array.isArray(saved['sections.hidden']) ? saved['sections.hidden'] : []);
  let customSections = Array.isArray(saved['sections.custom'])
    ? saved['sections.custom'].map((s) => ({
        overline: s?.overline || '',
        title: s?.title || '',
        body: s?.body || '',
        buttonLabel: s?.buttonLabel || '',
        buttonUrl: s?.buttonUrl || '',
      }))
    : [];
  const inputs = new Map();

  // Only values that differ from the built-in text are stored.
  const overrides = () => {
    const out = {};
    for (const f of FIELDS) {
      const v = (values[f.key] || '').trim();
      if (v && v !== f.default) out[f.key] = v;
    }
    const hidden = BUILTIN_SECTIONS.map((s) => s.id).filter((id) => hiddenSections.has(id));
    if (hidden.length) out['sections.hidden'] = hidden;
    const custom = customSections
      .map((s) => ({
        overline: (s.overline || '').trim(),
        title: (s.title || '').trim(),
        body: (s.body || '').trim(),
        buttonLabel: (s.buttonLabel || '').trim(),
        buttonUrl: (s.buttonUrl || '').trim(),
      }))
      .filter((s) => s.title || s.body);
    if (custom.length) out['sections.custom'] = custom;
    return out;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  const frame = h('iframe', { class: 'ct-frame', src: '/?preview=1', title: 'Landing page preview' });
  const push = () => frame.contentWindow?.postMessage({ type: 'abrak-content-preview', values: overrides() }, location.origin);
  let pushTimer;
  const pushSoon = () => { clearTimeout(pushTimer); pushTimer = setTimeout(push, 150); };
  frame.addEventListener('load', push);

  const dirtyLabel = h('span', { class: 'muted ct-dirty', hidden: true }, 'Unsaved changes');
  const err = h('p', { class: 'err', role: 'alert' });
  const refreshDirty = () => { dirtyLabel.hidden = same(overrides(), saved); };

  function fieldRow(f) {
    const input = f.type === 'area'
      ? h('textarea', { rows: f.rows || 3, maxlength: f.max, placeholder: f.default })
      : h('input', { type: 'text', maxlength: f.max, placeholder: f.default, inputmode: f.type === 'email' ? 'email' : null, autocomplete: 'off' });
    input.value = values[f.key];
    if (f.rtl) input.setAttribute('dir', 'rtl');
    const reset = h('button', { class: 'btn btn-ghost btn-sm ct-reset', type: 'button', title: 'Put the original text back', onclick: () => { input.value = f.default; sync(); } }, '↺ Original');
    const sync = () => {
      values[f.key] = input.value;
      const v = input.value.trim();
      reset.hidden = !v || v === f.default;
      pushSoon(); refreshDirty();
    };
    input.addEventListener('input', sync);
    reset.hidden = values[f.key].trim() === f.default;
    inputs.set(f.key, { input, sync });
    return h('div', { class: 'field' },
      h('div', { class: 'ct-label' }, h('label', {}, f.label), reset),
      input, f.hint && h('p', { class: 'pf-hint' }, f.hint));
  }

  function validate() {
    for (const f of FIELDS) {
      const v = (values[f.key] || '').trim();
      if (!v) continue;
      if (f.type === 'url' && !isUrlOk(v)) return `“${f.label}” must be an https:// address, a /page or a #section.`;
      if (f.type === 'email' && !EMAIL_RE.test(v)) return `“${f.label}” is not a valid e-mail address.`;
    }
    return '';
  }

  const saveBtn = h('button', { class: 'btn btn-gold', type: 'button', onclick: save }, 'Save changes');
  async function save() {
    err.textContent = '';
    const problem = validate();
    if (problem) { err.textContent = problem; return; }
    saveBtn.disabled = true;
    const value = overrides();
    const { error: e } = await sb.from(TABLE).upsert({ key: DOC, value, updated_by: userId || null });
    saveBtn.disabled = false;
    if (e) { err.textContent = e.message; return; }
    saved = value;
    refreshDirty();
    toast('Saved', 'The landing page is updated.');
  }

  async function resetAll() {
    if (!confirm('Put every text and link on the landing page back to the original? Your edits will be lost.')) return;
    const { error: e } = await sb.from(TABLE).delete().eq('key', DOC);
    if (e) { err.textContent = e.message; return; }
    saved = {};
    hiddenSections = new Set();
    customSections = [];
    for (const f of FIELDS) { const c = inputs.get(f.key); c.input.value = f.default; c.sync(); }
    renderSectionsManager();
    pushSoon();
    refreshDirty();
    toast('Reset', 'The landing page is back to the original text.');
  }

  // ----- Sections manager (show/hide built-in + add/remove custom) ---------
  const sectionsCard = h('div', { class: 'card' });
  function renderSectionsManager() {
    const toggles = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;margin:10px 0 18px' },
      ...BUILTIN_SECTIONS.map((s) => {
        const cb = h('input', { type: 'checkbox', checked: !hiddenSections.has(s.id) });
        cb.addEventListener('change', () => {
          if (cb.checked) hiddenSections.delete(s.id);
          else hiddenSections.add(s.id);
          pushSoon(); refreshDirty();
        });
        return h('label', { style: 'display:flex;align-items:center;gap:8px;cursor:pointer;margin:0' }, cb, h('span', {}, s.label));
      }));

    const customList = h('div', { style: 'display:flex;flex-direction:column;gap:14px;margin-top:12px' },
      ...customSections.map((sec, idx) => {
        const ovIn = h('input', { value: sec.overline, maxlength: 40, placeholder: 'Small label (optional)' });
        const tiIn = h('input', { value: sec.title, maxlength: 100, placeholder: 'Section title' });
        const boIn = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Section description' }, sec.body);
        const blIn = h('input', { value: sec.buttonLabel, maxlength: 40, placeholder: 'Button label (optional)' });
        const buIn = h('input', { value: sec.buttonUrl, maxlength: 300, placeholder: 'https://… or #contact' });
        const bind = (el, key) => el.addEventListener('input', () => { sec[key] = el.value; pushSoon(); refreshDirty(); });
        bind(ovIn, 'overline'); bind(tiIn, 'title'); bind(boIn, 'body'); bind(blIn, 'buttonLabel'); bind(buIn, 'buttonUrl');
        return h('div', { style: 'border:1px solid rgba(183,162,232,.22);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:10px' },
          h('div', { style: 'display:flex;justify-content:space-between;align-items:center' },
            h('strong', {}, `Custom section ${idx + 1}`),
            h('button', {
              type: 'button',
              class: 'btn btn-danger btn-sm',
              onclick: () => { customSections.splice(idx, 1); renderSectionsManager(); pushSoon(); refreshDirty(); },
            }, 'Remove')),
          ovIn, tiIn, boIn,
          h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px' }, blIn, buIn));
      }));

    sectionsCard.replaceChildren(
      h('h3', {}, 'Page sections'),
      h('p', { class: 'muted' }, 'Show or hide built-in sections, or add custom sections to the landing page.'),
      toggles,
      h('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-top:8px' },
        h('strong', {}, 'Custom sections'),
        h('button', {
          type: 'button',
          class: 'btn btn-gold btn-sm',
          onclick: () => {
            customSections.push({ overline: '', title: 'New section', body: '', buttonLabel: '', buttonUrl: '' });
            renderSectionsManager();
            pushSoon();
            refreshDirty();
          },
        }, '+ Add section')),
      customSections.length ? customList : h('p', { class: 'muted', style: 'margin:8px 0 0' }, 'No custom sections yet.'));
  }
  renderSectionsManager();

  const layout = h('div', { class: 'ct-layout' });
  const previewBtn = h('button', { class: 'btn btn-ghost btn-sm ct-toggle', type: 'button', onclick: () => {
    layout.classList.toggle('show-preview');
    previewBtn.textContent = layout.classList.contains('show-preview') ? 'Hide preview' : 'Show preview';
    pushSoon();
  } }, 'Show preview');

  layout.append(
    h('div', { class: 'ct-form' },
      sectionsCard,
      ...GROUPS.map((g) => h('div', { class: 'card' }, h('h3', {}, g.title), g.note && h('p', {}, g.note), ...g.fields.map(fieldRow))),
      err,
      h('div', { class: 'pf-footer ct-save' }, saveBtn, dirtyLabel, h('div', { class: 'spacer' }),
        h('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: resetAll }, 'Reset everything'))),
    h('div', { class: 'ct-preview' },
      h('div', { class: 'ct-preview-bar' }, h('b', {}, 'Live preview'), h('span', { class: 'muted' }, 'Updates as you type. Not published until you save.')),
      frame));

  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner wide' },
    h('div', { class: 'an-head' },
      h('div', {}, h('h2', { style: 'margin:0 0 4px' }, 'Landing page'),
        h('p', { class: 'muted', style: 'margin:0' }, 'Edit the text and links of the home page. Changes go live as soon as you save. Apps are in the Portfolio tab.')),
      h('div', { class: 'an-tools' }, previewBtn,
        h('a', { class: 'btn btn-ghost btn-sm', href: '/', target: '_blank', rel: 'noopener' }, 'View site ↗'))),
    layout)));
}

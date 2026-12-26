// Portfolio manager for the Abrak console: add, edit, reorder, hide and delete the
// apps shown on the public website, with their links, details and screenshots.
// Rows live in public.portfolio_apps (RLS: admins write, the public reads non-hidden);
// uploaded images live in the public `portfolio` storage bucket.
//
// ctx = { sb, h, toast, cfg } is passed in by console.js (keeps this file free of
// circular imports).

import { mascotLoader } from './loader.js?v=ads6';

const BUCKET = 'portfolio';
const TABLE = 'portfolio_apps';
const STATUS = { published: 'Published', development: 'Under development', hidden: 'Hidden' };
const STATUS_HELP = {
  published: 'Live on the website with its store buttons.',
  development: 'Live on the website with an “Under development” badge. Store buttons stay hidden; a Play or website link can still show.',
  hidden: 'Not shown anywhere on the website. Only you can see it here.',
};
const KINDS = [['store', 'Store'], ['web', 'Website']];
const PRESETS = [
  { label: 'Google Play', kind: 'store', url: 'https://play.google.com/store/apps/details?id=' },
  { label: 'Cafe Bazaar', kind: 'store', url: 'https://cafebazaar.ir/app/' },
  { label: 'App Store', kind: 'store', url: 'https://apps.apple.com/app/' },
  { label: 'Website', kind: 'web', url: 'https://' },
];
const EXT = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// A value starting with "/" or "http" is used as-is; anything else is a storage object path.
const isStorage = (p) => !!p && !p.startsWith('/') && !/^https?:\/\//i.test(p);
export function imageUrl(cfg, p) {
  if (!p) return '';
  return isStorage(p) ? `${cfg.supabaseUrl}/storage/v1/object/public/${BUCKET}/${p}` : p;
}
export function publicUrl(cfg, p) {
  const u = imageUrl(cfg, p);
  if (!u) return '';
  return u.startsWith('/') ? 'https://abrak-studio.netlify.app' + u : u;
}
export function campaignFromPortfolioApp(cfg, app) {
  let play = '', bazaar = '', appStore = '', web = '';
  for (const l of (app.links || [])) {
    const u = (l.url || '').trim();
    if (!u) continue;
    if (!play && /play\.google\.com/i.test(u)) play = u;
    else if (!bazaar && /cafebazaar\.ir/i.test(u)) bazaar = u;
    else if (!appStore && /apps\.apple\.com/i.test(u)) appStore = u;
    else if (!web && (l.kind === 'web' || /^https?:\/\//i.test(u))) web = u;
  }
  return {
    slug: app.slug,
    name: (app.name || app.slug || '').slice(0, 80),
    active: app.status === 'published',
    weight: 1,
    host_deny: [app.slug],
    headline_en: (app.tagline || app.name || '').slice(0, 80),
    body_en: (app.card_blurb || '').slice(0, 200),
    cta_en: 'Get',
    cta_fa: 'نصب',
    icon_url: publicUrl(cfg, app.icon_path),
    play_url: play,
    bazaar_url: bazaar,
    app_store_url: appStore,
    web_url: web,
  };
}
const storagePaths = (a) => new Set([a.icon_path, ...(a.screenshots || []).map((s) => s.path)].filter(isStorage));
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const validUrl = (u) => {
  if (/^\/(?!\/)\S*$/.test(u)) return true;
  try { return new URL(u).protocol === 'https:'; } catch { return false; }
};
const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = (x) => JSON.parse(JSON.stringify(x));

// Names for the Analytics view (slug -> name). Falls back to the caller's defaults on error.
export async function loadAppNames(sb) {
  const { data, error } = await sb.from(TABLE).select('slug,name').order('sort_order');
  if (error || !data?.length) return null;
  return Object.fromEntries(data.map((a) => [a.slug, a.name]));
}

// Resize and re-encode an image in the browser (WebP when supported) before uploading.
async function toImage(file, maxW, maxH) {
  if (!/^image\//.test(file.type)) throw new Error(`“${file.name}” is not an image.`);
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxW / bmp.width, maxH / bmp.height);
  const w = Math.max(1, Math.round(bmp.width * scale));
  const hgt = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = hgt;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, hgt);
  bmp.close?.();
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.86));
  if (!blob) throw new Error(`Could not process “${file.name}”.`);
  return blob;
}

export function renderPortfolio(view, ctx, param) {
  if (param) return renderEditor(view, ctx, param);
  return renderList(view, ctx);
}

// ---------- list ------------------------------------------------------------
async function renderList(view, ctx) {
  const { sb, h, toast, cfg } = ctx;
  const box = h('div', { class: 'pf-list' }, mascotLoader('Loading apps…'));
  const err = h('p', { class: 'err' });
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner wide' },
    h('div', { class: 'an-head' },
      h('div', {}, h('h2', { style: 'margin:0 0 4px' }, 'Portfolio'),
        h('p', { class: 'muted', style: 'margin:0' }, 'The apps on the Abrak website. Changes go live as soon as you save.')),
      h('div', { class: 'an-tools' },
        h('a', { class: 'btn btn-ghost btn-sm', href: '/#portfolio', target: '_blank', rel: 'noopener' }, 'View site ↗'),
        h('a', { class: 'btn btn-gold btn-sm', href: '#/portfolio/new' }, '+ Add app'))),
    err, h('div', { class: 'card' }, box))));

  let apps = [];
  let busy = false;

  async function load() {
    err.textContent = '';
    const { data, error } = await sb.from(TABLE).select('*').order('sort_order').order('created_at');
    if (error) { err.textContent = 'Could not load apps: ' + error.message; box.replaceChildren(); return; }
    apps = data;
    draw();
  }

  async function move(i, dir) {
    const j = i + dir;
    if (busy || j < 0 || j >= apps.length) return;
    busy = true;
    [apps[i], apps[j]] = [apps[j], apps[i]];
    draw();
    const updates = apps.map((a, idx) => ({ a, order: (idx + 1) * 10 })).filter(({ a, order }) => a.sort_order !== order);
    const results = await Promise.all(updates.map(({ a, order }) => sb.from(TABLE).update({ sort_order: order }).eq('id', a.id)));
    const bad = results.find((r) => r.error);
    busy = false;
    if (bad) { toast('Could not save the order', bad.error.message); await load(); return; }
    updates.forEach(({ a, order }) => { a.sort_order = order; });
  }

  function iconNode(a) {
    const img = h('img', { src: imageUrl(cfg, a.icon_path), alt: '', width: 48, height: 48 });
    return h('span', { class: 'pf-icon' + (a.icon_crop ? ' pf-icon--crop' : '') }, img);
  }

  function draw() {
    if (!apps.length) {
      box.replaceChildren(h('div', { class: 'empty' }, 'No apps yet. Use “Add app” to create the first one.'));
      return;
    }
    box.replaceChildren(...apps.map((a, i) => h('div', { class: 'pf-row' },
      iconNode(a),
      h('div', { class: 'pf-main' },
        h('div', { class: 'pf-name' }, a.name, h('span', { class: 'pill', 'data-v': a.status }, STATUS[a.status] || a.status)),
        h('div', { class: 'pf-sub' }, `/apps/${a.slug}/ · ${a.links.length} link${a.links.length === 1 ? '' : 's'} · ${a.screenshots.length} screenshot${a.screenshots.length === 1 ? '' : 's'}`)),
      h('div', { class: 'pf-actions' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === 0, 'aria-label': `Move ${a.name} up`, onclick: () => move(i, -1) }, '↑'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === apps.length - 1, 'aria-label': `Move ${a.name} down`, onclick: () => move(i, 1) }, '↓'),
        a.status !== 'hidden' && h('a', { class: 'btn btn-ghost btn-sm', href: `/apps/${a.slug}/`, target: '_blank', rel: 'noopener' }, 'View ↗'),
        h('a', { class: 'btn btn-gold btn-sm', href: `#/portfolio/${a.id}` }, 'Edit')))));
  }

  await load();
}

// ---------- editor ----------------------------------------------------------
async function renderEditor(view, ctx, id) {
  const { sb, h, toast, cfg } = ctx;
  const isNew = id === 'new';
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' }, mascotLoader(isNew ? 'Preparing a new app…' : 'Loading app…'))));

  let app;
  if (isNew) {
    const { data } = await sb.from(TABLE).select('sort_order').order('sort_order', { ascending: false }).limit(1);
    app = { slug: '', name: '', card_blurb: '', tagline: '', about: [], note: '', store_name: '', icon_path: '', icon_crop: false,
      status: 'development', sort_order: ((data?.[0]?.sort_order) || 0) + 10, links: [], screenshots: [] };
  } else {
    const { data, error } = await sb.from(TABLE).select('*').eq('id', id).maybeSingle();
    if (error || !data) {
      view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' },
        h('div', { class: 'card' }, h('h3', {}, 'App not found'), h('p', {}, error ? error.message : 'It may have been deleted.'),
          h('a', { class: 'btn btn-ghost', href: '#/portfolio' }, '← Portfolio')))));
      return;
    }
    app = data;
  }

  const draft = clone(app);
  draft.aboutText = (app.about || []).join('\n\n');
  let savedPaths = storagePaths(app);   // objects already referenced by the saved row
  let uploaded = new Set();             // objects uploaded in this session, not yet saved
  let slugTouched = !isNew;

  const err = h('p', { class: 'err', role: 'alert' });
  const preview = h('div', { class: 'pf-preview' });
  const iconBox = h('div', { class: 'pf-icon-box' });
  const linksBox = h('div', { class: 'pf-links' });
  const shotsBox = h('div', { class: 'pf-shots' });

  const field = (label, input, hint, extra) => h('div', { class: 'field' + (extra ? ' ' + extra : '') },
    h('label', {}, label), input, hint && h('p', { class: 'pf-hint' }, hint));
  const text = (key, opts = {}) => {
    const el = h('input', { type: 'text', maxlength: opts.max, placeholder: opts.placeholder, readonly: opts.readonly, value: draft[key] ?? '' });
    el.addEventListener('input', () => { draft[key] = el.value; drawPreview(); opts.onInput?.(el); });
    return el;
  };

  // --- basics ---
  const nameIn = text('name', { max: 80, placeholder: 'MyTasks', onInput: (el) => {
    if (!slugTouched) { draft.slug = slugify(el.value); slugIn.value = draft.slug; }
  } });
  const slugIn = text('slug', { max: 60, placeholder: 'my-tasks', readonly: !isNew, onInput: () => { slugTouched = true; } });
  const statusSel = h('select', { onchange: (e) => { draft.status = e.target.value; statusHelp.textContent = STATUS_HELP[draft.status]; drawPreview(); } },
    ...Object.entries(STATUS).map(([v, l]) => h('option', { value: v, selected: v === draft.status }, l)));
  const statusHelp = h('p', { class: 'pf-hint' }, STATUS_HELP[draft.status]);
  const statusField = field('Status', statusSel);
  statusField.append(statusHelp);
  const blurbIn = text('card_blurb', { max: 200, placeholder: 'A friendly, focused task manager.' });
  const taglineIn = text('tagline', { max: 200, placeholder: 'Shown under the name on the app page' });
  const storeNameIn = text('store_name', { max: 120, placeholder: 'Only if the store listing is named differently' });
  const noteIn = text('note', { max: 300, placeholder: 'e.g. On the store it is listed as Inkbound Diary.' });
  const aboutIn = h('textarea', { rows: 7, placeholder: 'One paragraph per blank line.', maxlength: 4000 });
  aboutIn.value = draft.aboutText;
  aboutIn.addEventListener('input', () => { draft.aboutText = aboutIn.value; });

  // --- icon ---
  const iconInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const cropBox = h('input', { type: 'checkbox', style: 'width:auto', checked: draft.icon_crop });
  cropBox.addEventListener('change', () => { draft.icon_crop = cropBox.checked; drawIcon(); drawPreview(); });
  iconInput.addEventListener('change', async () => {
    const f = iconInput.files[0]; iconInput.value = '';
    if (!f || !needSlug()) return;
    err.textContent = '';
    try {
      const path = await upload(`${draft.slug}/icon-${stamp()}`, await toImage(f, 512, 512));
      draft.icon_path = path; drawIcon(); drawPreview();
    } catch (e) { err.textContent = e.message || String(e); }
  });
  function drawIcon() {
    iconBox.replaceChildren(
      h('span', { class: 'pf-icon pf-icon--lg' + (draft.icon_crop ? ' pf-icon--crop' : '') },
        draft.icon_path ? h('img', { src: imageUrl(cfg, draft.icon_path), alt: '' }) : h('span', { class: 'pf-icon-empty' }, 'No icon')),
      h('div', { class: 'pf-icon-tools' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => iconInput.click() }, draft.icon_path ? 'Replace icon…' : 'Upload icon…'),
        h('label', { class: 'pf-check' }, cropBox, ' Zoom in on the centre (for icons with padding)'),
        h('p', { class: 'pf-hint' }, 'Square image. It is resized to 512 px in your browser.')),
      iconInput);
  }

  // --- links ---
  function drawLinks() {
    const rows = draft.links.map((l, i) => {
      const kind = h('select', { 'aria-label': 'Link type', onchange: (e) => { l.kind = e.target.value; drawPreview(); } },
        ...KINDS.map(([v, t]) => h('option', { value: v, selected: v === l.kind }, t)));
      const label = h('input', { type: 'text', maxlength: 60, placeholder: 'Label', 'aria-label': 'Label', list: 'pf-labels', value: l.label });
      label.addEventListener('input', () => { l.label = label.value; drawPreview(); });
      const url = h('input', { type: 'text', maxlength: 500, placeholder: 'https://… or /apps/…', 'aria-label': 'URL', value: l.url });
      url.addEventListener('input', () => { l.url = url.value.trim(); });
      return h('div', { class: 'pf-link' }, kind, label, url,
        h('div', { class: 'pf-mini' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === 0, 'aria-label': 'Move link up', onclick: () => swap(draft.links, i, i - 1, drawLinks) }, '↑'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === draft.links.length - 1, 'aria-label': 'Move link down', onclick: () => swap(draft.links, i, i + 1, drawLinks) }, '↓'),
          h('button', { class: 'btn btn-danger btn-sm', type: 'button', 'aria-label': 'Remove link', onclick: () => { draft.links.splice(i, 1); drawLinks(); drawPreview(); } }, '✕')));
    });
    linksBox.replaceChildren(
      h('datalist', { id: 'pf-labels' }, ...PRESETS.map((p) => h('option', { value: p.label }))),
      ...(rows.length ? rows : [h('p', { class: 'muted' }, 'No links yet. The first store link becomes the main (gold) button.')]),
      h('div', { class: 'pf-presets' }, ...PRESETS.map((p) =>
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { draft.links.push({ ...p }); drawLinks(); drawPreview(); } }, '+ ' + p.label))));
  }

  // --- screenshots ---
  const shotInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const shotBtn = h('button', { class: 'btn btn-gold btn-sm', type: 'button', onclick: () => shotInput.click() }, '+ Add screenshots…');
  shotInput.addEventListener('change', async () => {
    const files = [...shotInput.files]; shotInput.value = '';
    if (!files.length || !needSlug()) return;
    err.textContent = '';
    shotBtn.disabled = true;
    const failed = [];
    for (const [i, f] of files.entries()) {
      shotBtn.textContent = `Uploading ${i + 1} of ${files.length}…`;
      try {
        const path = await upload(`${draft.slug}/shot-${stamp()}`, await toImage(f, 1080, 2400));
        draft.screenshots.push({ path, caption: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') });
        drawShots();
      } catch (e) { failed.push(e.message || String(e)); }
    }
    shotBtn.disabled = false; shotBtn.textContent = '+ Add screenshots…';
    if (failed.length) err.textContent = failed.join(' ');
  });
  function drawShots() {
    const cards = draft.screenshots.map((s, i) => {
      const cap = h('input', { type: 'text', maxlength: 120, placeholder: 'Caption', 'aria-label': 'Caption', value: s.caption });
      cap.addEventListener('input', () => { s.caption = cap.value; });
      return h('div', { class: 'pf-shot' },
        h('img', { src: imageUrl(cfg, s.path), alt: s.caption || 'Screenshot', loading: 'lazy' }), cap,
        h('div', { class: 'pf-mini' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === 0, 'aria-label': 'Move screenshot earlier', onclick: () => swap(draft.screenshots, i, i - 1, drawShots) }, '←'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === draft.screenshots.length - 1, 'aria-label': 'Move screenshot later', onclick: () => swap(draft.screenshots, i, i + 1, drawShots) }, '→'),
          h('button', { class: 'btn btn-danger btn-sm', type: 'button', 'aria-label': 'Remove screenshot', onclick: () => { draft.screenshots.splice(i, 1); drawShots(); } }, '✕')));
    });
    shotsBox.replaceChildren(...(cards.length ? cards : [h('p', { class: 'muted' }, 'No screenshots yet.')]));
  }

  // --- helpers ---
  function swap(list, i, j, redraw) {
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]]; redraw();
  }
  function needSlug() {
    if (SLUG_RE.test(draft.slug)) return true;
    err.textContent = 'Set a valid slug first (lowercase letters, numbers and dashes). Uploads are filed under it.';
    slugIn.focus();
    return false;
  }
  async function upload(prefix, blob) {
    const path = `${prefix}.${EXT[blob.type] || 'webp'}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (error) throw new Error('Upload failed: ' + error.message);
    uploaded.add(path);
    return path;
  }
  async function removeObjects(paths) {
    const list = [...paths];
    if (list.length) await sb.storage.from(BUCKET).remove(list).catch((e) => console.warn('storage cleanup failed', e));
  }

  function drawPreview() {
    const tag = draft.status === 'published' ? ['card-tag', 'Available now'] : draft.status === 'development' ? ['card-tag card-tag--dev', 'Under development'] : ['card-tag card-tag--hidden', 'Hidden'];
    const playLinks = draft.links.filter((l) => l.label && l.url && l.kind === 'web');
    const buttons = draft.status === 'published'
      ? draft.links.filter((l) => l.label && l.url).map((l, i) => h('span', { class: 'pf-chip' + (i === 0 ? ' gold' : '') }, `${l.kind === 'web' ? '' : 'Get it on '}${l.label}`))
      : draft.status === 'development'
        ? [...playLinks.map((l, i) => h('span', { class: 'pf-chip' + (i === 0 ? ' gold' : '') }, l.label)), h('span', { class: 'pf-chip dev' }, 'Under development')]
        : [];
    preview.replaceChildren(
      h('div', { class: 'pf-pcard' },
        h('span', { class: 'pf-icon pf-icon--lg' + (draft.icon_crop ? ' pf-icon--crop' : '') },
          draft.icon_path ? h('img', { src: imageUrl(cfg, draft.icon_path), alt: '' }) : h('span', { class: 'pf-icon-empty' }, '?')),
        h('div', {}, h('b', {}, draft.name || 'App name'), h('p', {}, draft.card_blurb || 'Short text for the home-page card'), h('span', { class: tag[0] }, tag[1]))),
      buttons.length ? h('div', { class: 'pf-pbtns' }, ...buttons) : '');
  }

  function validate() {
    const name = draft.name.trim();
    if (!name) return 'Give the app a name.';
    if (!SLUG_RE.test(draft.slug)) return 'The slug may only use lowercase letters, numbers and single dashes.';
    for (const [i, l] of draft.links.entries()) {
      const n = `Link ${i + 1}`;
      if (!l.label.trim()) return `${n} needs a label.`;
      if (!validUrl(l.url)) return `${n} (${l.label}) needs a full https:// address or a site path starting with /.`;
      if (PRESETS.some((p) => p.url === l.url)) return `${n} (${l.label}) is unfinished: add the app’s address after ${l.url}`;
    }
    if (draft.screenshots.some((s) => !s.path)) return 'A screenshot has no image.';
    return '';
  }

  const saveBtn = h('button', { class: 'btn btn-gold', type: 'button', onclick: save }, isNew ? 'Create app' : 'Save changes');
  async function save() {
    err.textContent = '';
    const problem = validate();
    if (problem) { err.textContent = problem; return; }
    saveBtn.disabled = true;
    const payload = {
      name: draft.name.trim(), card_blurb: draft.card_blurb.trim(), tagline: draft.tagline.trim(),
      about: draft.aboutText.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean),
      note: draft.note.trim(), store_name: draft.store_name.trim(),
      icon_path: draft.icon_path, icon_crop: draft.icon_crop, status: draft.status, sort_order: draft.sort_order,
      links: draft.links.map((l) => ({ label: l.label.trim(), url: l.url.trim(), kind: l.kind })),
      screenshots: draft.screenshots.map((s) => ({ path: s.path, caption: s.caption.trim() })),
    };
    if (isNew) payload.slug = draft.slug;
    const q = isNew ? sb.from(TABLE).insert(payload).select().single()
      : sb.from(TABLE).update(payload).eq('id', app.id).select().single();
    const { data, error } = await q;
    saveBtn.disabled = false;
    if (error) {
      err.textContent = error.code === '23505' ? 'Another app already uses this slug.' : error.message;
      return;
    }
    // Drop storage files that are no longer referenced (removed screenshots, replaced icon).
    const keep = storagePaths(data);
    await removeObjects([...savedPaths, ...uploaded].filter((p) => !keep.has(p)));
    savedPaths = keep; uploaded = new Set();
    if (isNew) {
      const { error: adErr } = await sb.from('ad_campaigns')
        .upsert(campaignFromPortfolioApp(cfg, data), { onConflict: 'slug', ignoreDuplicates: true });
      if (adErr) console.warn('Could not auto-create ad campaign:', adErr.message);
    }
    toast('Saved', isNew ? `${data.name} is live on the website and added to Ads.` : `${data.name} is live on the website.`);
    if (isNew) location.hash = `#/portfolio/${data.id}`;
    else app = data;
  }

  async function cancel() {
    await removeObjects([...uploaded].filter((p) => !savedPaths.has(p)));
    location.hash = '#/portfolio';
  }

  async function remove() {
    if (!confirm(`Delete “${app.name}” and its uploaded images? This cannot be undone.`)) return;
    err.textContent = '';
    const { error } = await sb.from(TABLE).delete().eq('id', app.id);
    if (error) { err.textContent = error.message; return; }
    await removeObjects(new Set([...storagePaths(app), ...savedPaths, ...uploaded]));
    toast('Deleted', app.name);
    location.hash = '#/portfolio';
  }

  // --- layout ---
  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner' },
    h('div', { class: 'an-head' },
      h('div', {}, h('a', { href: '#/portfolio', style: 'font-weight:800;text-decoration:none' }, '← Portfolio'),
        h('h2', { style: 'margin:6px 0 0' }, isNew ? 'Add an app' : app.name)),
      !isNew && app.status !== 'hidden' && h('a', { class: 'btn btn-ghost btn-sm', href: `/apps/${app.slug}/`, target: '_blank', rel: 'noopener' }, 'View live ↗')),
    h('div', { class: 'card' }, h('h3', {}, 'Details'),
      field('Name', nameIn),
      field('Slug', slugIn, isNew ? 'Used in the page address: /apps/<slug>/. It cannot be changed later.' : `Page address: /apps/${app.slug}/ (fixed).`),
      statusField,
      field('Home-card text', blurbIn, 'One short line shown on the card on the home page.'),
      field('Tagline', taglineIn, 'Shown under the name on the app page.'),
      field('About', aboutIn, 'Paragraphs on the app page. Leave a blank line between paragraphs.'),
      field('Store listing name (optional)', storeNameIn),
      field('Note (optional)', noteIn, 'A small line under the tagline.')),
    h('div', { class: 'card' }, h('h3', {}, 'Icon'), iconBox),
    h('div', { class: 'card' }, h('h3', {}, 'Links'),
      h('p', {}, 'Store and website buttons on the app page. Store buttons show only while Published. A Play or website link can also show while the app is Under development.'), linksBox),
    h('div', { class: 'card' }, h('h3', {}, 'Screenshots'),
      h('p', {}, 'Shown in this order on the app page. Large images are resized in your browser and saved as WebP.'),
      shotsBox, h('div', { style: 'margin-top:12px' }, shotBtn, shotInput)),
    h('div', { class: 'card' }, h('h3', {}, 'Preview'), preview),
    err,
    h('div', { class: 'pf-footer' },
      saveBtn,
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: cancel }, isNew ? 'Cancel' : 'Back'),
      h('div', { class: 'spacer' }),
      !isNew && h('button', { class: 'btn btn-danger', type: 'button', onclick: remove }, 'Delete app')))));
  drawIcon(); drawLinks(); drawShots(); drawPreview();
  if (isNew) nameIn.focus();
}

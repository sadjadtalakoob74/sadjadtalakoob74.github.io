// Services manager for the Abrak console: add, edit, reorder, hide and delete
// the services shown on the public website (#services).
// Rows live in public.studio_services (RLS: admins write, public reads non-hidden);
// uploaded icons live in the public `portfolio` storage bucket.

import { mascotLoader } from './loader.js?v=ads6';

const BUCKET = 'portfolio';
const TABLE = 'studio_services';
const STATUS = { published: 'Published', development: 'Under development', hidden: 'Hidden' };
const EXT = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const isStorage = (p) => !!p && !p.startsWith('/') && !/^https?:\/\//i.test(p);
const imageUrl = (cfg, p) => !p ? '' : (isStorage(p) ? `${cfg.supabaseUrl}/storage/v1/object/public/${BUCKET}/${p}` : p);
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

async function uploadImage(ctx, slug, file) {
  const ext = EXT[file.type];
  if (!ext) throw new Error('Please choose a WebP, PNG or JPEG image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Image must be 5 MB or smaller.');
  const path = `services/${slug}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await ctx.sb.storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

export async function renderServices(view, ctx, target) {
  const { sb, h, toast, cfg } = ctx;
  const box = h('div', { class: 'pf-list' }, mascotLoader('Loading services…'));
  const err = h('p', { class: 'err' });

  if (!target) {
    view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner wide' },
      h('div', { class: 'an-head' },
        h('div', {},
          h('h2', { style: 'margin:0 0 4px' }, 'Services'),
          h('p', { class: 'muted', style: 'margin:0' }, 'The services promoted on the Abrak website. Changes go live as soon as you save.')),
        h('div', { class: 'an-tools' },
          h('a', { class: 'btn btn-ghost btn-sm', href: '/#services', target: '_blank', rel: 'noopener' }, 'View site ↗'),
          h('a', { class: 'btn btn-gold btn-sm', href: '#/services/new' }, '+ Add service'))),
      err,
      h('div', { class: 'card' }, box))));
  } else {
    view.replaceChildren(mascotLoader('Loading service…'));
  }

  const { data: items, error } = await sb.from(TABLE).select('*').order('sort_order').order('created_at');
  if (error) {
    if (target) {
      view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner wide' },
        h('div', { class: 'card' }, h('p', { class: 'err' }, 'Could not load services: ' + error.message)))));
    } else {
      err.textContent = 'Could not load services: ' + error.message;
      box.replaceChildren();
    }
    return;
  }

  if (target) {
    const item = target === 'new' ? null : items.find((s) => s.id === target);
    if (target !== 'new' && !item) { toast('Service not found'); location.hash = '#/services'; return; }
    renderEditor(view, ctx, item, items);
    return;
  }

  let busy = false;
  async function move(idx, dir) {
    const other = idx + dir;
    if (busy || other < 0 || other >= items.length) return;
    busy = true;
    [items[idx], items[other]] = [items[other], items[idx]];
    draw();
    const updates = items.map((s, i) => sb.from(TABLE).update({ sort_order: (i + 1) * 10 }).eq('id', s.id));
    const results = await Promise.all(updates);
    busy = false;
    const fail = results.find((r) => r.error);
    if (fail) { toast('Could not save order', fail.error.message); renderServices(view, ctx); return; }
  }

  function iconNode(s) {
    const src = imageUrl(cfg, s.icon_path);
    const img = src ? h('img', { src, alt: '', width: 48, height: 48 }) : null;
    return h('span', { class: 'pf-icon' }, img || s.name.slice(0, 1).toUpperCase());
  }

  function draw() {
    if (!items.length) {
      box.replaceChildren(h('div', { class: 'empty' }, 'No services yet. Use “+ Add service” to create the first one.'));
      return;
    }
    box.replaceChildren(...items.map((s, i) => h('div', { class: 'pf-row' },
      iconNode(s),
      h('div', { class: 'pf-main' },
        h('div', { class: 'pf-name' },
          s.name,
          h('span', { class: 'pill', 'data-v': s.status }, STATUS[s.status] || s.status),
          s.badge ? h('span', { class: 'pill' }, s.badge) : null),
        h('div', { class: 'pf-sub' }, `${s.slug} · ${s.card_blurb || 'No blurb yet'}`)),
      h('div', { class: 'pf-actions' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === 0, 'aria-label': `Move ${s.name} up`, onclick: () => move(i, -1) }, '↑'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: i === items.length - 1, 'aria-label': `Move ${s.name} down`, onclick: () => move(i, 1) }, '↓'),
        h('a', { class: 'btn btn-gold btn-sm', href: `#/services/${s.id}` }, 'Edit')))));
  }
  draw();
}

function renderEditor(view, ctx, item, all) {
  const { sb, h, toast, cfg } = ctx;
  const isNew = !item;
  const draft = {
    name: item?.name || '',
    slug: item?.slug || '',
    badge: item?.badge || '',
    card_blurb: item?.card_blurb || '',
    icon_path: item?.icon_path || '',
    inquiry_title: item?.inquiry_title || '',
    inquiry_lead: item?.inquiry_lead || '',
    inquiry_placeholder: item?.inquiry_placeholder || '',
    status: item?.status || 'published',
  };
  let slugTouched = !isNew;

  const nameIn = h('input', { value: draft.name, maxlength: 80, placeholder: 'e.g. Abrak Direct Path', required: true });
  const slugIn = h('input', { value: draft.slug, maxlength: 60, placeholder: 'e.g. abrak-direct-path', required: true });
  const badgeIn = h('input', { value: draft.badge, maxlength: 40, placeholder: 'e.g. Network SDK' });
  const statusSel = h('select', {},
    ...Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: draft.status === k }, v)));
  const blurbIn = h('input', { value: draft.card_blurb, maxlength: 200, placeholder: 'Short one-line description shown on the card' });
  const iconIn = h('input', { value: draft.icon_path, placeholder: '/assets/img/services/abrak-ai.svg or upload below' });
  const iconImg = h('img', { src: imageUrl(cfg, draft.icon_path), alt: '', width: 48, height: 48 });
  const iconWrap = h('span', { class: 'pf-icon' }, iconImg);
  iconWrap.hidden = !draft.icon_path;

  const inqTitleIn = h('input', { value: draft.inquiry_title, maxlength: 120, placeholder: 'e.g. Ask about Abrak Direct Path' });
  const inqLeadIn = h('textarea', { rows: 2, maxlength: 300, placeholder: 'Helper text shown at the top of the inquiry form' }, draft.inquiry_lead);
  const inqPhIn = h('input', { value: draft.inquiry_placeholder, maxlength: 200, placeholder: 'Message box placeholder when a visitor clicks this card' });

  nameIn.addEventListener('input', () => {
    if (!slugTouched) slugIn.value = slugify(nameIn.value);
  });
  slugIn.addEventListener('input', () => { slugTouched = true; });
  iconIn.addEventListener('input', () => {
    const src = imageUrl(cfg, iconIn.value.trim());
    iconImg.src = src;
    iconWrap.hidden = !src;
  });

  const fileIn = h('input', { type: 'file', accept: 'image/webp,image/png,image/jpeg', hidden: true });
  const uploadBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => fileIn.click() }, 'Upload icon');
  fileIn.addEventListener('change', async () => {
    const file = fileIn.files?.[0];
    if (!file) return;
    const slug = slugify(slugIn.value || nameIn.value || 'service');
    uploadBtn.disabled = true;
    uploadBtn.textContent = 'Uploading…';
    try {
      const path = await uploadImage(ctx, slug, file);
      iconIn.value = path;
      iconImg.src = imageUrl(cfg, path);
      iconWrap.hidden = false;
      toast('Icon uploaded');
    } catch (err) {
      toast(err.message);
    } finally {
      uploadBtn.disabled = false;
      uploadBtn.textContent = 'Upload icon';
      fileIn.value = '';
    }
  });

  const saveBtn = h('button', { type: 'submit', class: 'btn btn-gold' }, isNew ? 'Create service' : 'Save changes');
  const field = (label, input) => h('div', { class: 'field' }, h('label', {}, label), input);

  const form = h('form', { class: 'pf-form' },
    h('div', { class: 'pf-grid' },
      field('Name', nameIn),
      field('Slug', slugIn),
      field('Badge', badgeIn),
      field('Status', statusSel)),
    field('Card blurb', blurbIn),
    h('div', { class: 'field' },
      h('label', {}, 'Icon path or URL'),
      h('div', { style: 'display:flex;gap:12px;align-items:center' }, iconWrap, h('div', { style: 'flex:1' }, iconIn), uploadBtn, fileIn)),
    h('h3', { style: 'margin:20px 0 8px' }, 'Inquiry form'),
    field('Dialog title', inqTitleIn),
    field('Dialog subtitle', inqLeadIn),
    field('Message placeholder', inqPhIn),
    h('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-top:20px;gap:12px' },
      isNew
        ? h('span')
        : h('button', {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            onclick: async () => {
              if (!confirm(`Delete "${item.name}"?`)) return;
              const { error } = await sb.from(TABLE).delete().eq('id', item.id);
              if (error) { toast(error.message); return; }
              toast('Service deleted');
              location.hash = '#/services';
            },
          }, 'Delete service'),
      h('div', { style: 'display:flex;gap:10px' },
        h('a', { class: 'btn btn-ghost', href: '#/services' }, 'Cancel'),
        saveBtn)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameIn.value.trim();
    const slug = slugIn.value.trim().toLowerCase();
    if (!name) { toast('Name is required'); return; }
    if (!SLUG_RE.test(slug)) { toast('Slug must be lowercase letters, numbers, and hyphens'); return; }

    const payload = {
      name,
      slug,
      badge: badgeIn.value.trim(),
      card_blurb: blurbIn.value.trim(),
      icon_path: iconIn.value.trim(),
      inquiry_title: inqTitleIn.value.trim(),
      inquiry_lead: inqLeadIn.value.trim(),
      inquiry_placeholder: inqPhIn.value.trim(),
      status: statusSel.value,
    };
    if (isNew) {
      const maxOrder = all.reduce((m, s) => Math.max(m, s.sort_order || 0), 0);
      payload.sort_order = maxOrder + 10;
    }

    saveBtn.disabled = true;
    const res = isNew
      ? await sb.from(TABLE).insert(payload).select().single()
      : await sb.from(TABLE).update(payload).eq('id', item.id).select().single();
    saveBtn.disabled = false;
    if (res.error) { toast(res.error.message); return; }
    toast(isNew ? 'Service created' : 'Service saved');
    location.hash = '#/services';
  });

  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner wide' },
    h('div', { class: 'an-head' },
      h('div', {},
        h('h2', { style: 'margin:0 0 4px' }, isNew ? 'Add service' : `Edit ${item.name}`),
        h('p', { class: 'muted', style: 'margin:0' }, 'Changes appear on the website as soon as you save.')),
      h('div', { class: 'an-tools' },
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/services' }, '← Back to services'))),
    h('div', { class: 'card', style: 'padding:24px' }, form))));
}

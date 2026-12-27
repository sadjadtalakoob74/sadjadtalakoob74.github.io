// Abrak Pay per-app payment configuration screen.
// Rows live in public.pay_app_configs (admins write, apps read active rows).

import { mascotLoader } from './loader.js?v=ads6';
import { imageUrl } from './portfolio.js?v=ads12';
import { payRequestsCard } from './pay-requests.js?v=pay3';

const TABLE = 'pay_app_configs';

const METHODS = [
  {
    id: 'ticket',
    name: 'Support ticket',
    tag: 'Manual · Worldwide',
    hint: 'Creates a pay-via-support ticket in the Abrak console for manual verification.',
  },
  {
    id: 'google',
    name: 'Google Play',
    tag: 'Android · Billing',
    hint: 'Subscriptions, one-time unlocks, and consumables via Google Play Billing.',
  },
  {
    id: 'bazaar',
    name: 'Cafe Bazaar',
    tag: 'Iran · Poolakey',
    hint: 'In-app purchases and subscriptions via Cafe Bazaar Poolakey SDK.',
  },
];

const splitCsv = (s) => String(s || '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
const joinCsv = (arr) => (Array.isArray(arr) ? arr.join(', ') : '');

export function renderPay(view, ctx) {
  const { sb, h, toast, cfg } = ctx;
  const err = h('p', { class: 'err' });
  const list = h('div', { class: 'ad-list' }, mascotLoader('Loading apps…'));
  const editor = h('div', { class: 'ad-editor' },
    h('div', { class: 'ad-empty' }, 'Pick an app to configure its Abrak Pay methods and SKUs.'));

  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner ads' },
    h('div', { class: 'an-head' },
      h('div', {}, h('h2', { style: 'margin:0 0 4px' }, 'Abrak Pay'),
        h('p', { class: 'muted', style: 'margin:0' },
          'Configure payment rails per app — Support ticket, Google Play, and Cafe Bazaar — then apply.'))),
    payRequestsCard(ctx),
    err,
    h('div', { class: 'ad-layout' },
      h('div', { class: 'card ad-side' }, h('h3', {}, 'Apps'), list),
      editor))));

  let rows = [];
  let portfolioBySlug = new Map();
  let selectedId = null;
  let draft = null;
  let activeMethod = 'ticket';
  let dirty = false;

  async function load(keepId) {
    err.textContent = '';
    const [payRes, pfRes] = await Promise.all([
      sb.from(TABLE).select('*').order('name'),
      sb.from('portfolio_apps').select('id,slug,name,icon_path,links').order('sort_order'),
    ]);
    if (payRes.error) {
      err.textContent = 'Could not load Abrak Pay configs: ' + payRes.error.message;
      list.replaceChildren();
      return;
    }
    rows = payRes.data || [];
    const pfApps = pfRes.data || [];
    portfolioBySlug = new Map(pfApps.map((a) => [a.slug, a]));

    // Auto-seed any portfolio app that does not have a pay config yet.
    const existing = new Set(rows.map((r) => r.slug));
    const missing = pfApps.filter((a) => a.slug && !existing.has(a.slug));
    if (missing.length) {
      const seed = missing.map((a) => ({
        slug: a.slug,
        name: a.name || a.slug,
        active: true,
        methods: ['ticket', 'google', 'bazaar'],
      }));
      const { data: added, error: syncErr } = await sb.from(TABLE)
        .upsert(seed, { onConflict: 'slug', ignoreDuplicates: true })
        .select();
      if (!syncErr && added?.length) rows = [...rows, ...added];
    }

    rows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const next = rows.find((r) => r.id === keepId) || rows[0];
    if (next) select(next);
    else {
      list.replaceChildren(h('p', { class: 'muted', style: 'margin:8px 0' }, 'No apps yet.'));
      editor.replaceChildren(h('div', { class: 'ad-empty' }, 'Add an app in Portfolio first.'));
    }
  }

  function iconFor(slug) {
    const pf = portfolioBySlug.get(slug);
    if (pf?.icon_path && cfg) return imageUrl(cfg, pf.icon_path);
    return '/assets/img/abrak-mark.png';
  }

  function select(row) {
    selectedId = row.id;
    draft = structuredClone(row);
    draft.methods = Array.isArray(draft.methods) ? [...draft.methods] : [];
    activeMethod = draft.methods[0] || 'ticket';
    dirty = false;
    drawList();
    drawEditor();
  }

  function markDirty() {
    dirty = true;
    const applyBtn = editor.querySelector('[data-apply]');
    const revertBtn = editor.querySelector('[data-revert]');
    if (applyBtn) { applyBtn.disabled = false; applyBtn.textContent = 'Apply'; }
    if (revertBtn) revertBtn.disabled = false;
  }

  function drawList() {
    list.replaceChildren(...rows.map((r) => {
      const methods = Array.isArray(r.methods) ? r.methods : [];
      return h('button', {
        type: 'button',
        class: 'ad-item' + (r.id === selectedId ? ' active' : ''),
        onclick: () => select(r),
      },
        h('span', { class: 'ad-icon' }, h('img', { src: iconFor(r.slug), alt: '' })),
        h('div', { class: 'ad-item-copy' },
          h('div', { class: 'ad-item-name' },
            h('span', {}, r.name),
            h('span', { class: 'pill ' + (r.active ? 'open' : 'closed') }, r.active ? 'LIVE' : 'OFF')),
          h('div', { class: 'ad-item-sub' },
            `${methods.length} method${methods.length === 1 ? '' : 's'} · ${r.slug}`)));
    }));
  }

  function toggleMethod(id, on) {
    const set = new Set(draft.methods || []);
    if (on) set.add(id); else set.delete(id);
    draft.methods = METHODS.map((m) => m.id).filter((m) => set.has(m));
    markDirty();
    drawEditor();
  }

  async function save() {
    const applyBtn = editor.querySelector('[data-apply]');
    if (applyBtn) { applyBtn.disabled = true; applyBtn.textContent = 'Applying…'; }
    err.textContent = '';
    const payload = {
      active: !!draft.active,
      methods: draft.methods || [],
      google_product_ids: draft.google_product_ids || [],
      google_consumable_ids: draft.google_consumable_ids || [],
      bazaar_package_id: (draft.bazaar_package_id || '').trim(),
      bazaar_rsa_public_key: (draft.bazaar_rsa_public_key || '').trim(),
      bazaar_product_ids: draft.bazaar_product_ids || [],
      bazaar_subscription_ids: draft.bazaar_subscription_ids || [],
      ticket_rpc_name: (draft.ticket_rpc_name || 'create_pay_via_support_ticket').trim(),
      ticket_hint_en: (draft.ticket_hint_en || '').trim(),
      ticket_hint_fa: (draft.ticket_hint_fa || '').trim(),
      notes: (draft.notes || '').trim(),
    };
    const { data, error } = await sb.from(TABLE).update(payload).eq('id', draft.id).select().single();
    if (error) {
      err.textContent = 'Could not save: ' + error.message;
      if (applyBtn) { applyBtn.disabled = false; applyBtn.textContent = 'Apply'; }
      return;
    }
    rows = rows.map((r) => (r.id === data.id ? data : r));
    select(data);
    toast('Abrak Pay updated', `${data.name} payment config is live.`);
  }

  function methodConfigCard() {
    if (activeMethod === 'google') {
      return h('div', { class: 'card' },
        h('h3', { style: 'margin:0 0 6px' }, 'Google Play Billing'),
        h('p', { class: 'muted', style: 'margin:0 0 12px;font-size:13px' },
          'Comma or newline separated product IDs from Google Play Console.'),
        h('div', { class: 'field' },
          h('label', {}, 'Subscriptions & one-time product IDs'),
          h('textarea', {
            rows: 2,
            placeholder: 'pro_monthly, pro_yearly, pro_lifetime',
            value: joinCsv(draft.google_product_ids),
            oninput: (e) => { draft.google_product_ids = splitCsv(e.target.value); markDirty(); drawPreview(); },
          })),
        h('div', { class: 'field' },
          h('label', {}, 'Consumable product IDs (optional)'),
          h('input', {
            placeholder: 'coins_100, coins_500',
            value: joinCsv(draft.google_consumable_ids),
            oninput: (e) => { draft.google_consumable_ids = splitCsv(e.target.value); markDirty(); drawPreview(); },
          })));
    }
    if (activeMethod === 'bazaar') {
      return h('div', { class: 'card' },
        h('h3', { style: 'margin:0 0 6px' }, 'Cafe Bazaar (Poolakey)'),
        h('p', { class: 'muted', style: 'margin:0 0 12px;font-size:13px' },
          'Package ID, RSA key, and SKUs registered in Cafe Bazaar developer panel.'),
        h('div', { class: 'field' },
          h('label', {}, 'Android package ID'),
          h('input', {
            placeholder: 'ir.sadjadtalakoob.my_tasks',
            value: draft.bazaar_package_id || '',
            oninput: (e) => { draft.bazaar_package_id = e.target.value; markDirty(); drawPreview(); },
          })),
        h('div', { class: 'field' },
          h('label', {}, 'RSA public key (Base64)'),
          h('textarea', {
            rows: 2,
            placeholder: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A…',
            value: draft.bazaar_rsa_public_key || '',
            oninput: (e) => { draft.bazaar_rsa_public_key = e.target.value; markDirty(); drawPreview(); },
          })),
        h('div', { class: 'field' },
          h('label', {}, 'One-time product IDs'),
          h('input', {
            placeholder: 'pro_once',
            value: joinCsv(draft.bazaar_product_ids),
            oninput: (e) => { draft.bazaar_product_ids = splitCsv(e.target.value); markDirty(); drawPreview(); },
          })),
        h('div', { class: 'field' },
          h('label', {}, 'Subscription IDs (optional)'),
          h('input', {
            placeholder: 'pro_sub_monthly',
            value: joinCsv(draft.bazaar_subscription_ids),
            oninput: (e) => { draft.bazaar_subscription_ids = splitCsv(e.target.value); markDirty(); drawPreview(); },
          })));
    }
    return h('div', { class: 'card' },
      h('h3', { style: 'margin:0 0 6px' }, 'Support ticket payment'),
      h('p', { class: 'muted', style: 'margin:0 0 12px;font-size:13px' },
        'RPC and helper text shown when a user pays by opening a support ticket.'),
      h('div', { class: 'field' },
        h('label', {}, 'Supabase RPC name'),
        h('input', {
          placeholder: 'create_pay_via_support_ticket',
          value: draft.ticket_rpc_name || '',
          oninput: (e) => { draft.ticket_rpc_name = e.target.value; markDirty(); drawPreview(); },
        })),
      h('div', { class: 'field' },
        h('label', {}, 'Hint (English)'),
        h('input', {
          placeholder: 'Send your receipt in the ticket and we activate Pro manually.',
          value: draft.ticket_hint_en || '',
          oninput: (e) => { draft.ticket_hint_en = e.target.value; markDirty(); drawPreview(); },
        })),
      h('div', { class: 'field' },
        h('label', {}, 'Hint (Persian)'),
        h('input', {
          dir: 'rtl',
          placeholder: 'رسید پرداخت را در تیکت ارسال کنید تا نسخه پرو فعال شود.',
          value: draft.ticket_hint_fa || '',
          oninput: (e) => { draft.ticket_hint_fa = e.target.value; markDirty(); drawPreview(); },
        })));
  }

  let previewBox = null;
  function drawPreview() {
    if (!previewBox || !draft) return;
    const enabled = METHODS.filter((m) => (draft.methods || []).includes(m.id));
    previewBox.replaceChildren(
      h('div', { style: 'display:grid;gap:8px' },
        ...(enabled.length
          ? enabled.map((m) => h('div', {
              style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--border)',
            },
            h('div', {},
              h('div', { style: 'font-weight:700;font-size:13px' }, m.name),
              h('div', { class: 'muted', style: 'font-size:12px' },
                m.id === 'google'
                  ? `${(draft.google_product_ids || []).length} SKUs`
                  : m.id === 'bazaar'
                    ? (draft.bazaar_package_id || 'Package ID not set')
                    : (draft.ticket_rpc_name || 'create_pay_via_support_ticket'))),
            h('span', { class: 'ad-pill is-on' }, 'ON')))
          : [h('p', { class: 'muted', style: 'margin:0;font-size:13px' }, 'No payment methods enabled for this app.')])));
  }

  function drawEditor() {
    if (!draft) return;
    const enabled = new Set(draft.methods || []);
    const methodCards = METHODS.map((m) => {
      const on = enabled.has(m.id);
      return h('div', {
        class: 'ad-format' + (activeMethod === m.id ? ' selected' : '') + (on ? '' : ' off'),
        onclick: () => { activeMethod = m.id; drawEditor(); },
      },
        h('div', { class: 'ad-format-top' },
          h('strong', {}, m.name),
          h('label', { class: 'ad-switch', onclick: (e) => e.stopPropagation() },
            h('input', {
              type: 'checkbox',
              checked: on,
              onchange: (e) => toggleMethod(m.id, e.target.checked),
            }),
            on ? 'On' : 'Off')),
        h('p', { class: 'muted', style: 'margin:0;font-size:12px;line-height:1.45' }, m.hint),
        h('div', { class: 'ad-format-size' }, m.tag));
    });

    previewBox = h('div', {});
    drawPreview();

    editor.replaceChildren(h('div', { class: 'ad-editor-inner' },
      h('div', { class: 'card ad-toolbar' },
        h('div', { class: 'ad-toolbar-id' },
          h('span', { class: 'ad-icon lg' }, h('img', { src: iconFor(draft.slug), alt: '' })),
          h('div', {},
            h('div', { style: 'display:flex;align-items:center;gap:10px' },
              h('strong', {}, draft.name),
              h('label', { class: 'ad-switch' },
                h('input', {
                  type: 'checkbox',
                  checked: !!draft.active,
                  onchange: (e) => { draft.active = e.target.checked; markDirty(); },
                }),
                'Live')),
            h('div', { class: 'muted', style: 'font-size:13px' }, draft.slug))),
        h('div', { class: 'spacer' }),
        h('button', {
          type: 'button',
          class: 'btn',
          'data-revert': '',
          disabled: !dirty,
          onclick: () => { const orig = rows.find((r) => r.id === selectedId); if (orig) select(orig); },
        }, 'Revert'),
        h('button', {
          type: 'button',
          class: 'btn btn-gold',
          'data-apply': '',
          disabled: !dirty,
          onclick: save,
        }, dirty ? 'Apply' : 'Applied')),

      h('div', { class: 'ad-split' },
        h('div', { class: 'ad-form' },
          h('div', { class: 'card' },
            h('h3', { style: 'margin:0 0 4px' }, 'Payment methods'),
            h('p', { class: 'muted', style: 'margin:0 0 12px;font-size:13px' },
              'Tap a method to edit its settings. Use the switch to turn that rail on or off for this app.'),
            h('div', { class: 'ad-formats' }, ...methodCards)),
          methodConfigCard(),
          h('div', { class: 'card' },
            h('h3', { style: 'margin:0 0 6px' }, 'Internal notes'),
            h('textarea', {
              rows: 2,
              placeholder: 'Pricing notes, store review reminders, or rollout status…',
              value: draft.notes || '',
              oninput: (e) => { draft.notes = e.target.value; markDirty(); },
            }))),
        h('div', { class: 'card ad-preview-card' },
          h('h3', { style: 'margin:0 0 4px' }, 'Active checkout rails'),
          h('p', { class: 'muted', style: 'margin:0 0 12px;font-size:13px' },
            'What this app will offer when AbrakPay loads its config.'),
          previewBox))));
  }

  load();
}

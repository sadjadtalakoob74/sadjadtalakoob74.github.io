// Abrak AI per-app configuration screen.
// Rows live in public.ai_app_configs (admins write, apps read active rows).

import { mascotLoader } from './loader.js?v=ads6';
import { imageUrl } from './portfolio.js?v=ads12';

const TABLE = 'ai_app_configs';

const FEATURES = [
  { id: 'chat', name: 'Chat', tag: 'Multi-turn', hint: 'Conversational assistant with history.' },
  { id: 'summarize', name: 'Summarize', tag: 'Text', hint: 'Short summaries of notes, tasks, or articles.' },
  { id: 'translate', name: 'Translate', tag: 'EN / FA', hint: 'Natural translation between English and Persian.' },
  { id: 'vision', name: 'Vision', tag: 'Image input', hint: 'Analyze photos, screenshots, or scanned receipts.' },
  { id: 'voice', name: 'Voice', tag: 'Audio', hint: 'Speech-to-text or voice assistant workflows.' },
  { id: 'structured', name: 'Structured JSON', tag: 'Schema', hint: 'Typed JSON extraction for app actions.' },
];

const PROVIDERS = [
  { id: 'gemini', name: 'Google Gemini' },
  { id: 'openai', name: 'OpenAI' },
  { id: 'anthropic', name: 'Anthropic Claude' },
  { id: 'openrouter', name: 'OpenRouter' },
  { id: 'custom', name: 'Custom endpoint' },
];

export function renderAi(view, ctx) {
  const { sb, h, toast, cfg } = ctx;
  const err = h('p', { class: 'err' });
  const list = h('div', { class: 'ad-list' }, mascotLoader('Loading apps…'));
  const editor = h('div', { class: 'ad-editor' },
    h('div', { class: 'ad-empty' }, 'Pick an app to configure its Abrak AI models, features, and limits.'));

  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner ads' },
    h('div', { class: 'an-head' },
      h('div', {}, h('h2', { style: 'margin:0 0 4px' }, 'Abrak AI'),
        h('p', { class: 'muted', style: 'margin:0' },
          'Manage AI capabilities, default models, quotas, and system prompts per app, then apply.'))),
    err,
    h('div', { class: 'ad-layout' },
      h('div', { class: 'card ad-side' }, h('h3', {}, 'Apps'), list),
      editor))));

  let rows = [];
  let portfolioBySlug = new Map();
  let selectedId = null;
  let draft = null;
  let dirty = false;

  async function load(keepId) {
    err.textContent = '';
    const [aiRes, pfRes] = await Promise.all([
      sb.from(TABLE).select('*').order('name'),
      sb.from('portfolio_apps').select('id,slug,name,icon_path').order('sort_order'),
    ]);
    if (aiRes.error) {
      err.textContent = 'Could not load Abrak AI configs: ' + aiRes.error.message;
      list.replaceChildren();
      return;
    }
    rows = aiRes.data || [];
    const pfApps = pfRes.data || [];
    portfolioBySlug = new Map(pfApps.map((a) => [a.slug, a]));

    const existing = new Set(rows.map((r) => r.slug));
    const missing = pfApps.filter((a) => a.slug && !existing.has(a.slug));
    if (missing.length) {
      const seed = missing.map((a) => ({
        slug: a.slug,
        name: a.name || a.slug,
        active: true,
        providers: ['gemini'],
        default_provider: 'gemini',
        default_model: 'gemini-2.5-flash',
        features: ['chat', 'summarize'],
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
    draft.features = Array.isArray(draft.features) ? [...draft.features] : [];
    draft.providers = Array.isArray(draft.providers) ? [...draft.providers] : ['gemini'];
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
    drawPreview();
  }

  function drawList() {
    list.replaceChildren(...rows.map((r) => h('button', {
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
          `${r.default_model || 'no model'} · ${(r.features || []).length} features`)))));
  }

  function toggleFeature(id, on) {
    const set = new Set(draft.features || []);
    if (on) set.add(id); else set.delete(id);
    draft.features = FEATURES.map((f) => f.id).filter((f) => set.has(f));
    markDirty();
    drawEditor();
  }

  function toggleProvider(id, on) {
    const set = new Set(draft.providers || []);
    if (on) set.add(id); else set.delete(id);
    draft.providers = PROVIDERS.map((p) => p.id).filter((p) => set.has(p));
    if (draft.providers.length && !draft.providers.includes(draft.default_provider)) {
      draft.default_provider = draft.providers[0];
    }
    markDirty();
    drawEditor();
  }

  async function save() {
    const applyBtn = editor.querySelector('[data-apply]');
    if (applyBtn) { applyBtn.disabled = true; applyBtn.textContent = 'Applying…'; }
    err.textContent = '';
    const temp = Number(draft.temperature);
    const maxTok = Number(draft.max_tokens);
    const daily = Number(draft.daily_limit_per_user);
    const payload = {
      active: !!draft.active,
      providers: draft.providers || [],
      default_provider: (draft.default_provider || 'gemini').trim(),
      default_model: (draft.default_model || '').trim(),
      fallback_model: (draft.fallback_model || '').trim(),
      features: draft.features || [],
      temperature: Number.isFinite(temp) ? Math.min(2, Math.max(0, temp)) : 0.7,
      max_tokens: Number.isFinite(maxTok) ? Math.min(128000, Math.max(64, Math.round(maxTok))) : 1024,
      daily_limit_per_user: Number.isFinite(daily) ? Math.max(0, Math.round(daily)) : 30,
      system_prompt: (draft.system_prompt || '').trim(),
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
    toast('Abrak AI updated', `${data.name} AI config is live.`);
  }

  let previewPre = null;
  function drawPreview() {
    if (!previewPre || !draft) return;
    previewPre.textContent = JSON.stringify({
      app: draft.slug,
      active: !!draft.active,
      provider: draft.default_provider,
      model: draft.default_model,
      fallback: draft.fallback_model || null,
      features: draft.features || [],
      temperature: Number(draft.temperature ?? 0.7),
      max_tokens: Number(draft.max_tokens ?? 1024),
      daily_limit_per_user: Number(draft.daily_limit_per_user ?? 30),
    }, null, 2);
  }

  function drawEditor() {
    if (!draft) return;
    const enabledFeatures = new Set(draft.features || []);
    const enabledProviders = new Set(draft.providers || []);

    const featureCards = FEATURES.map((f) => {
      const on = enabledFeatures.has(f.id);
      return h('div', {
        class: 'ad-format' + (on ? '' : ' off'),
        onclick: () => toggleFeature(f.id, !on),
      },
        h('div', { class: 'ad-format-top' },
          h('strong', {}, f.name),
          h('label', { class: 'ad-switch', onclick: (e) => e.stopPropagation() },
            h('input', {
              type: 'checkbox',
              checked: on,
              onchange: (e) => toggleFeature(f.id, e.target.checked),
            }),
            on ? 'On' : 'Off')),
        h('p', { class: 'muted', style: 'margin:0;font-size:12px;line-height:1.45' }, f.hint),
        h('div', { class: 'ad-format-size' }, f.tag));
    });

    previewPre = h('pre', {
      style: 'margin:0;padding:12px;border-radius:12px;background:rgba(0,0,0,.28);border:1px solid var(--line);font-size:12px;overflow:auto;color:#d6d0f0',
    });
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
            h('h3', { style: 'margin:0 0 4px' }, 'AI features'),
            h('p', { class: 'muted', style: 'margin:0 0 12px;font-size:13px' },
              'Turn capabilities on or off for this app.'),
            h('div', { class: 'ad-formats' }, ...featureCards)),

          h('div', { class: 'card' },
            h('h3', { style: 'margin:0 0 8px' }, 'Model & limits'),
            h('div', { class: 'ad-hosts', style: 'margin-bottom:14px' },
              ...PROVIDERS.map((p) => h('label', { class: 'ad-switch' },
                h('input', {
                  type: 'checkbox',
                  checked: enabledProviders.has(p.id),
                  onchange: (e) => toggleProvider(p.id, e.target.checked),
                }),
                p.name))),
            h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px' },
              h('div', { class: 'field' },
                h('label', {}, 'Default provider'),
                h('select', {
                  value: draft.default_provider || 'gemini',
                  onchange: (e) => { draft.default_provider = e.target.value; markDirty(); },
                }, ...PROVIDERS.map((p) => h('option', { value: p.id, selected: p.id === draft.default_provider }, p.name)))),
              h('div', { class: 'field' },
                h('label', {}, 'Default model'),
                h('input', {
                  placeholder: 'gemini-2.5-flash',
                  value: draft.default_model || '',
                  oninput: (e) => { draft.default_model = e.target.value; markDirty(); },
                })),
              h('div', { class: 'field' },
                h('label', {}, 'Fallback model (optional)'),
                h('input', {
                  placeholder: 'gpt-4o-mini',
                  value: draft.fallback_model || '',
                  oninput: (e) => { draft.fallback_model = e.target.value; markDirty(); },
                })),
              h('div', { class: 'field' },
                h('label', {}, 'Temperature (0–2)'),
                h('input', {
                  type: 'number',
                  step: '0.1',
                  min: '0',
                  max: '2',
                  value: String(draft.temperature ?? 0.7),
                  oninput: (e) => { draft.temperature = e.target.value; markDirty(); },
                })),
              h('div', { class: 'field' },
                h('label', {}, 'Max tokens'),
                h('input', {
                  type: 'number',
                  min: '64',
                  max: '128000',
                  value: String(draft.max_tokens ?? 1024),
                  oninput: (e) => { draft.max_tokens = e.target.value; markDirty(); },
                })),
              h('div', { class: 'field' },
                h('label', {}, 'Daily limit / user (0 = unlimited)'),
                h('input', {
                  type: 'number',
                  min: '0',
                  value: String(draft.daily_limit_per_user ?? 30),
                  oninput: (e) => { draft.daily_limit_per_user = e.target.value; markDirty(); },
                })))),

          h('div', { class: 'card' },
            h('h3', { style: 'margin:0 0 6px' }, 'System prompt'),
            h('textarea', {
              rows: 4,
              placeholder: 'You are a calm, helpful assistant inside this Abrak Studio app…',
              value: draft.system_prompt || '',
              oninput: (e) => { draft.system_prompt = e.target.value; markDirty(); },
            }))),

        h('div', { class: 'card ad-preview-card' },
          h('h3', { style: 'margin:0 0 4px' }, 'Runtime config'),
          h('p', { class: 'muted', style: 'margin:0 0 12px;font-size:13px' },
            'Live payload this app receives from Abrak AI.'),
          previewPre))));
  }

  load();
}

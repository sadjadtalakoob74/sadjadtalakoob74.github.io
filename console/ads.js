// House-ad campaigns for Abrak Studio apps.
// Rows live in public.ad_campaigns (admins write, the public reads active rows).

import { mascotLoader } from './loader.js?v=ads6';
import { imageUrl, publicUrl, campaignFromPortfolioApp } from './portfolio.js?v=ads12';

const TABLE = 'ad_campaigns';

const FORMATS = [
  { id: 'banner', name: 'Banner', size: '320 × 50', hint: 'A thin strip at the edge of a screen.' },
  { id: 'large_banner', name: 'Large banner', size: '320 × 100', hint: 'A taller strip with room for a second line.' },
  { id: 'medium_rectangle', name: 'Medium rectangle', size: '300 × 250', hint: 'A square card that sits inside a page.' },
  { id: 'interstitial', name: 'Interstitial', size: 'Full screen', hint: 'Covers the app at a natural pause.' },
  { id: 'rewarded', name: 'Rewarded', size: 'Full screen', hint: 'The person watches, then claims a reward.' },
  { id: 'native', name: 'Native', size: 'In-feed card', hint: 'Looks like a row in the host app.' },
  { id: 'app_open', name: 'App open', size: 'Full screen', hint: 'Shown when the app comes back to the front.' },
  { id: 'image_banner', name: 'Image card', size: 'In-feed · Image', hint: 'A card with your image above the headline. Landscape, square or portrait.' },
  { id: 'image_interstitial', name: 'Image interstitial', size: 'Full screen · Image', hint: 'A portrait image fills the screen. Landscape and square sit above the text.' },
  { id: 'video_interstitial', name: 'Video interstitial', size: 'Full screen · Video', hint: 'A portrait video fills the screen. Landscape and square sit above the text.' },
  { id: 'rewarded_video', name: 'Rewarded video', size: 'Full screen · Video', hint: 'The person watches a landscape or portrait video, then claims a reward.' },
  { id: 'native_media', name: 'Native media', size: 'In-feed · Image/Video', hint: 'A feed card with your video, or your image when there is no video.' },
];

// Which file a format shows: 'image', 'video', or '' for icon-only formats.
function mediaKind(format, row) {
  if (format === 'image_banner' || format === 'image_interstitial') return 'image';
  if (format === 'video_interstitial' || format === 'rewarded_video') return 'video';
  if (format === 'native_media') return row.video_url ? 'video' : 'image';
  return '';
}

const ALL_FORMATS = FORMATS.map((f) => f.id);

const STUDIO_VIDEOS = [
  { label: 'Riddle Diary promo (9:16)', path: 'https://cdn.jsdelivr.net/gh/sadjadtalakoob74/abrak-ads-media@e7743f758af6ffa9ba1ab484efb3e92c8939a098/videos/riddle-diary-promo.mp4' },
  { label: 'Winterhollow promo (9:16)', path: 'https://cdn.jsdelivr.net/gh/sadjadtalakoob74/abrak-ads-media@82f3541bb3508c50bbda81a660c9c11bf47aff14/videos/winterhollow-promo.mp4' },
  { label: 'Arcane Cup promo (16:9)', path: 'https://cdn.jsdelivr.net/gh/sadjadtalakoob74/abrak-ads-media@a8d132b471ba361549bfaefcea519f0ee78e1556/videos/arcane-cup-promo.mp4' },
  { label: 'Abrak Studio reel (9:16)', path: 'https://cdn.jsdelivr.net/gh/sadjadtalakoob74/abrak-ads-media@a8d132b471ba361549bfaefcea519f0ee78e1556/videos/abrak-studio-promo-reel.mp4' },
  { label: 'MyTasks showreel (16:9)', path: 'https://cdn.jsdelivr.net/gh/sadjadtalakoob74/abrak-ads-media@a8d132b471ba361549bfaefcea519f0ee78e1556/videos/mytasks-showreel.mp4' },
  { label: 'MyTasks FA intro (9:16)', path: 'https://cdn.jsdelivr.net/gh/sadjadtalakoob74/abrak-ads-media@a8d132b471ba361549bfaefcea519f0ee78e1556/videos/mytasks-intro-fa-9x16.mp4' },
];

const HOSTS = [
  { id: 'mytasks', name: 'MyTasks' },
  { id: 'winterhollow', name: 'Winterhollow' },
  { id: 'arcane-cup', name: 'Arcane Cup' },
  { id: 'riddle-diary', name: 'Riddle Diary' },
];

export function renderAds(view, ctx) {
  const { sb, h, toast, cfg } = ctx;
  const err = h('p', { class: 'err' });
  const list = h('div', { class: 'ad-list' }, mascotLoader('Loading campaigns…'));
  const editor = h('div', { class: 'ad-editor' },
    h('div', { class: 'ad-empty' }, 'Pick a campaign to edit its formats and copy.'));

  view.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-inner ads' },
    h('div', { class: 'an-head' },
      h('div', {}, h('h2', { style: 'margin:0 0 4px' }, 'Ads'),
        h('p', { class: 'muted', style: 'margin:0' },
          'House ads that free Abrak apps show for the rest of the studio. Pick a format by how it looks, edit the copy, then apply.'))),
    err,
    h('div', { class: 'ad-layout' },
      h('div', { class: 'card ad-side' }, h('h3', {}, 'Campaigns'), list),
      editor))));

  let rows = [];
  let portfolioBySlug = new Map();
  let selectedId = null;
  let draft = null;
  let previewFormat = 'banner';
  let previewLocale = 'en';
  let sampleShape = 'landscape'; // placeholder shape until a file is set
  let dirty = false;

  async function load(keepId) {
    err.textContent = '';
    const [adsRes, pfRes] = await Promise.all([
      sb.from(TABLE).select('*').order('weight', { ascending: false }).order('name'),
      sb.from('portfolio_apps').select('id,slug,name,card_blurb,tagline,icon_path,status,links,screenshots').order('sort_order'),
    ]);
    if (adsRes.error) {
      err.textContent = 'Could not load campaigns: ' + adsRes.error.message;
      list.replaceChildren();
      return;
    }
    rows = adsRes.data || [];
    const pfApps = pfRes.data || [];
    portfolioBySlug = new Map(pfApps.map((a) => [a.slug, a]));

    // Automatically add any portfolio apps that don't have an ad campaign yet.
    const existing = new Set(rows.map((r) => r.slug));
    const missing = pfApps.filter((a) => a.slug && !existing.has(a.slug));
    if (missing.length && cfg) {
      const { data: added, error: syncErr } = await sb.from(TABLE)
        .upsert(missing.map((a) => campaignFromPortfolioApp(cfg, a)), { onConflict: 'slug', ignoreDuplicates: true })
        .select();
      if (!syncErr && added?.length) {
        rows = [...rows, ...added];
      }
    }

    if (!rows.length) {
      list.replaceChildren(h('p', { class: 'muted' }, 'No campaigns yet. Add an app in Portfolio or run python3 scripts/seed-ads.py.'));
      return;
    }
    const next = rows.find((row) => row.id === (keepId || selectedId)) || rows[0];
    paintList();
    open(next, true);
  }

  function paintList() {
    list.replaceChildren(...rows.map((row) => {
      const on = row.id === selectedId;
      const formats = normalizeFormats(row.formats);
      const btn = h('button', {
        class: 'ad-item' + (on ? ' active' : ''),
        type: 'button',
        onclick: () => {
          if (dirty && !confirm('Leave without applying these changes?')) return;
          open(row, true);
        },
      },
        iconEl(row.icon_url, row.name),
        h('div', { class: 'ad-item-copy' },
          h('div', { class: 'ad-item-name' }, row.name,
            h('span', { class: 'pill', 'data-v': row.active ? 'published' : 'hidden' }, row.active ? 'Live' : 'Off')),
          h('div', { class: 'ad-item-sub' }, formats.length + ' formats · weight ' + (row.weight || 1))));
      return btn;
    }));
  }

  function open(row, resetDraft) {
    selectedId = row.id;
    if (resetDraft) {
      draft = clone(row);
      dirty = false;
      previewFormat = normalizeFormats(draft.formats)[0] || 'banner';
    }
    paintList();
    paintEditor();
  }

  function paintEditor() {
    if (!draft) return;
    const formats = normalizeFormats(draft.formats);

    const name = field('App name', draft.name, (v) => { draft.name = v; mark(); paintPreview(); paintListSoon(); }, 80);
    const imageField = field('Image URL (landscape, square or portrait)', draft.image_url, (v) => { draft.image_url = v; mark(); paintPreview(); syncPfSelection(); }, 500);
    const videoField = field('Video URL (.mp4, landscape, square or portrait)', draft.video_url, (v) => { draft.video_url = v; mark(); paintPreview(); syncPfSelection(); }, 500);
    const pfMedia = portfolioMediaPicker(imageField.querySelector('input'), videoField.querySelector('input'));
    function syncPfSelection() {
      if (!pfMedia) return;
      pfMedia.querySelectorAll('.ad-pf-thumb').forEach((btn) => {
        const current = btn.dataset.kind === 'video' ? (draft.video_url || '').trim() : (draft.image_url || '').trim();
        btn.classList.toggle('selected', current === btn.dataset.url);
      });
    }
    const weight = h('input', { type: 'range', min: '1', max: '100', value: String(draft.weight || 1) });
    const weightVal = h('span', { class: 'ad-weight-val' }, String(draft.weight || 1));
    weight.addEventListener('input', () => {
      draft.weight = Number(weight.value) || 1;
      weightVal.textContent = String(draft.weight);
      mark();
    });

    const active = h('input', { type: 'checkbox' });
    active.checked = !!draft.active;
    active.addEventListener('change', () => { draft.active = active.checked; mark(); });

    const localeEn = h('button', { class: 'btn btn-sm' + (previewLocale === 'en' ? ' btn-gold' : ' btn-ghost'), type: 'button',
      onclick: () => { previewLocale = 'en'; paintEditor(); } }, 'English');
    const localeFa = h('button', { class: 'btn btn-sm' + (previewLocale === 'fa' ? ' btn-gold' : ' btn-ghost'), type: 'button',
      onclick: () => { previewLocale = 'fa'; paintEditor(); } }, 'فارسی');

    const save = h('button', { class: 'btn btn-gold ad-apply', type: 'button' }, dirty ? 'Apply changes' : 'Applied');
    save.disabled = !dirty;
    save.addEventListener('click', () => saveDraft(save));

    const revert = h('button', { class: 'btn btn-ghost ad-revert', type: 'button', onclick: () => {
      const row = rows.find((r) => r.id === selectedId);
      if (row) open(row, true);
    } }, 'Revert');
    revert.disabled = !dirty;

    editor.replaceChildren(h('div', { class: 'ad-editor-inner' },
      h('div', { class: 'card ad-toolbar' },
        h('div', { class: 'ad-toolbar-id' },
          iconEl(draft.icon_url, draft.name, true),
          h('div', {},
            h('h3', { style: 'margin:0' }, draft.name || 'Untitled'),
            h('p', { class: 'muted', style: 'margin:2px 0 0' }, draft.slug))),
        h('label', { class: 'pf-check' }, active, 'Live'),
        h('div', { class: 'spacer' }),
        revert, save),

      h('div', { class: 'ad-split' },
        h('div', { class: 'ad-form' },
          h('div', { class: 'card' },
            h('h3', {}, 'Ad formats'),
            h('p', {}, 'Tap a format to preview it. Use the switch to turn that look on or off for this campaign.'),
            h('div', { class: 'ad-formats' }, ...FORMATS.map((fmt) => formatTile(fmt, formats))),
            h('div', { class: 'ad-format-actions' },
              h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => {
                draft.formats = ALL_FORMATS.slice();
                mark(); paintEditor();
              } }, 'Use every format'),
              h('span', { class: 'muted' }, formats.length + ' of ' + FORMATS.length + ' on'))),

          h('div', { class: 'card' },
            h('div', { class: 'an-head' },
              h('h3', { style: 'margin:0' }, 'Copy'),
              h('div', { class: 'an-tools' }, localeEn, localeFa)),
            h('p', {}, 'The preview follows this language. Host apps switch the same way when someone picks English or Persian.'),
            h('div', { class: 'ad-copy-grid' },
              field('Headline EN', draft.headline_en, (v) => { draft.headline_en = v; mark(); paintPreview(); }, 80),
              field('Headline FA', draft.headline_fa, (v) => { draft.headline_fa = v; mark(); paintPreview(); }, 80, true),
              area('Body EN', draft.body_en, (v) => { draft.body_en = v; mark(); paintPreview(); }, 200),
              area('Body FA', draft.body_fa, (v) => { draft.body_fa = v; mark(); paintPreview(); }, 200, true),
              field('Button EN', draft.cta_en, (v) => { draft.cta_en = v; mark(); paintPreview(); }, 24),
              field('Button FA', draft.cta_fa, (v) => { draft.cta_fa = v; mark(); paintPreview(); }, 24, true))),

          h('div', { class: 'card' },
            h('h3', {}, 'Campaign'),
            name,
            h('div', { class: 'field' },
              h('label', {}, 'Weight'),
              h('div', { class: 'ad-weight' }, weight, weightVal),
              h('p', { class: 'pf-hint' }, 'Higher weight shows this app more often.')),
            field('Icon URL', draft.icon_url, (v) => { draft.icon_url = v; mark(); paintPreview(); }, 400),
            imageField,
            videoField,
            pfMedia,
            field('Google Play', draft.play_url, (v) => { draft.play_url = v; mark(); }, 400),
            field('Cafe Bazaar', draft.bazaar_url, (v) => { draft.bazaar_url = v; mark(); }, 400),
            field('App Store', draft.app_store_url, (v) => { draft.app_store_url = v; mark(); }, 400),
            field('Web', draft.web_url, (v) => { draft.web_url = v; mark(); }, 400)),

          h('div', { class: 'card' },
            h('h3', {}, 'Where it can appear'),
            h('p', {}, 'A host never advertises itself. Leave “only these apps” empty to allow every host.'),
            hostChecks('Hide in these apps', 'host_deny'),
            hostChecks('Only these apps', 'host_allow'))),

        h('div', { class: 'card ad-preview-card' },
          h('div', { class: 'an-head' },
            h('h3', { style: 'margin:0' }, 'Preview'),
            h('span', { class: 'muted' }, formatMeta(previewFormat).name + ' · ' + formatMeta(previewFormat).size)),
          h('p', {}, formatMeta(previewFormat).hint),
          h('div', { class: 'ad-stage', id: 'ad-stage' }, previewNode(previewFormat, draft, previewLocale, false, sampleShape)),
          h('div', { class: 'ad-shape' }, shapeInfo()),
          h('p', { class: 'pf-hint' }, dirty ? 'Unapplied changes. Apply to send them to the apps.' : 'This is what free studio apps can show.')))));
  }

  function formatTile(fmt, enabled) {
    const on = enabled.includes(fmt.id);
    const selected = previewFormat === fmt.id;
    const toggle = h('input', { type: 'checkbox' });
    toggle.checked = on;
    toggle.addEventListener('click', (e) => e.stopPropagation());
    toggle.addEventListener('change', () => {
      const next = new Set(normalizeFormats(draft.formats));
      if (toggle.checked) next.add(fmt.id);
      else next.delete(fmt.id);
      if (!next.size) {
        toggle.checked = true;
        toast('Keep one format', 'A campaign needs at least one ad look.');
        return;
      }
      draft.formats = ALL_FORMATS.filter((id) => next.has(id));
      mark();
      paintEditor();
    });
    return h('div', {
      class: 'ad-format' + (selected ? ' selected' : '') + (on ? ' on' : ' off'),
      role: 'button',
      tabindex: '0',
      onclick: () => { previewFormat = fmt.id; paintEditor(); },
      onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          previewFormat = fmt.id;
          paintEditor();
        }
      },
    },
      h('div', { class: 'ad-format-top' },
        h('strong', {}, fmt.name),
        h('label', { class: 'ad-switch' }, toggle, h('span', {}, on ? 'On' : 'Off'))),
      h('div', { class: 'ad-mini' }, previewNode(fmt.id, draft, previewLocale, true, sampleShape)),
      h('div', { class: 'ad-format-size' }, fmt.size));
  }

  function hostChecks(label, key) {
    const selected = new Set(draft[key] || []);
    return h('div', { class: 'field' },
      h('label', {}, label),
      h('div', { class: 'ad-hosts' }, ...hostOptions().map((host) => {
        const box = h('input', { type: 'checkbox' });
        box.checked = selected.has(host.id);
        box.addEventListener('change', () => {
          const next = new Set(draft[key] || []);
          if (box.checked) next.add(host.id); else next.delete(host.id);
          draft[key] = [...next];
          mark();
        });
        return h('label', { class: 'pf-check' }, box, host.name);
      })));
  }

  function openMediaPreview(item, onUse) {
    const close = () => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const media = item.kind === 'video'
      ? h('video', { src: item.url, controls: true, autoplay: true, playsinline: true })
      : h('img', { src: item.url, alt: item.caption || '' });
    const overlay = h('div', {
      class: 'ad-lightbox',
      role: 'dialog',
      'aria-modal': 'true',
      onclick: (e) => { if (e.target === overlay) close(); },
    },
      h('div', { class: 'ad-lightbox-card' },
        h('div', { class: 'ad-lightbox-head' },
          h('strong', {}, item.caption || (item.kind === 'video' ? 'Video preview' : 'Image preview')),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: close, 'aria-label': 'Close preview' }, '×')),
        h('div', { class: 'ad-lightbox-body' }, media),
        h('div', { class: 'ad-lightbox-foot' },
          h('a', { class: 'btn btn-ghost btn-sm', href: item.url, target: '_blank', rel: 'noopener' }, 'Open file ↗'),
          h('button', {
            class: 'btn btn-gold btn-sm',
            type: 'button',
            onclick: () => { onUse(); close(); },
          }, item.kind === 'video' ? 'Use this video' : 'Use this image'))));
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
  }

  function portfolioMediaPicker(imageInput, videoInput) {
    const pfApp = portfolioBySlug.get(draft.slug);
    const items = [
      ...((pfApp?.screenshots || [])
        .filter((s) => s && s.path)
        .map((s) => ({
          url: cfg ? publicUrl(cfg, s.path) : s.path,
          previewUrl: cfg ? imageUrl(cfg, s.path) : s.path,
          caption: s.caption || '',
          kind: /\.(mp4|webm|mov|m4v)(\?|$)/i.test(s.path) ? 'video' : 'image',
        }))),
      ...STUDIO_VIDEOS.map((v) => ({
        url: cfg ? publicUrl(cfg, v.path) : v.path,
        previewUrl: v.path,
        caption: v.label,
        kind: 'video',
      })),
    ];
    const refreshSelection = () => {
      const hasFixed = !!((draft.image_url || '').trim() || (draft.video_url || '').trim());
      grid.querySelectorAll('.ad-pf-thumb').forEach((b) => {
        if (b.dataset.kind === 'shuffle') {
          b.classList.toggle('selected', !hasFixed);
        } else {
          const cur = b.dataset.kind === 'video' ? (draft.video_url || '').trim() : (draft.image_url || '').trim();
          b.classList.toggle('selected', cur === b.dataset.url);
        }
      });
    };
    const selectItem = (item) => {
      if (item.kind === 'video') {
        draft.video_url = item.url;
        if (videoInput) videoInput.value = item.url;
      } else {
        draft.image_url = item.url;
        if (imageInput) imageInput.value = item.url;
      }
      refreshSelection();
      mark();
      paintPreview();
    };
    const selectShuffle = () => {
      draft.image_url = '';
      draft.video_url = '';
      if (imageInput) imageInput.value = '';
      if (videoInput) videoInput.value = '';
      refreshSelection();
      mark();
      paintPreview();
    };
    const hasFixedMedia = !!((draft.image_url || '').trim() || (draft.video_url || '').trim());
    const shuffleTile = h('button', {
      class: 'ad-pf-thumb ad-pf-shuffle' + (!hasFixedMedia ? ' selected' : ''),
      type: 'button',
      title: 'Shuffle (default): no fixed media — the SDK rotates through all eligible ads',
      'data-url': '',
      'data-kind': 'shuffle',
      'aria-pressed': String(!hasFixedMedia),
      onclick: selectShuffle,
    },
      h('span', { class: 'ad-pf-shuffle-icon', 'aria-hidden': 'true' }, '🔀'),
      h('span', { class: 'ad-pf-tag' }, 'Shuffle · default'));
    const grid = h('div', { class: 'ad-pf-grid' }, shuffleTile, ...items.map((item) => {
      const current = item.kind === 'video' ? (draft.video_url || '').trim() : (draft.image_url || '').trim();
      let mediaEl;
      if (item.kind === 'video') {
        mediaEl = h('video', {
          src: item.previewUrl,
          muted: true,
          playsinline: true,
          loop: true,
          preload: 'metadata',
        });
        const seekToPoster = () => {
          if (mediaEl.readyState >= 1 && mediaEl.duration) {
            const target = Math.min(5, Math.max(0.6, mediaEl.duration * 0.25));
            if (Math.abs(mediaEl.currentTime - target) > 0.3) {
              try { mediaEl.currentTime = target; } catch {}
            }
          }
        };
        mediaEl.addEventListener('loadedmetadata', seekToPoster, { once: true });
        mediaEl.addEventListener('loadeddata', seekToPoster, { once: true });
      } else {
        mediaEl = h('img', { src: item.previewUrl, alt: item.caption, loading: 'lazy' });
      }
      const zoomBtn = h('span', {
        class: 'ad-pf-zoom',
        role: 'button',
        tabindex: '0',
        title: 'Preview full size',
        'aria-label': 'Preview full size',
        onclick: (e) => { e.stopPropagation(); openMediaPreview(item, () => selectItem(item)); },
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault(); e.stopPropagation();
            openMediaPreview(item, () => selectItem(item));
          }
        },
      }, '⤢');
      const thumb = h('button', {
        class: 'ad-pf-thumb' + (current === item.url ? ' selected' : ''),
        type: 'button',
        title: item.caption || (item.kind === 'video' ? 'Use video' : 'Use portfolio image'),
        'data-url': item.url,
        'data-kind': item.kind,
        onclick: () => selectItem(item),
      },
        mediaEl,
        zoomBtn,
        h('span', { class: 'ad-pf-tag' }, item.caption || (item.kind === 'video' ? '▶ Video' : 'Image')));
      if (item.kind === 'video') {
        thumb.addEventListener('mouseenter', () => { mediaEl.play().catch(() => {}); });
        thumb.addEventListener('mouseleave', () => { mediaEl.pause(); });
      }
      return thumb;
    }));
    return h('div', { class: 'ad-pf-media' },
      h('div', { class: 'ad-pf-head' },
        h('label', { style: 'margin:0' }, 'Portfolio & studio media'),
        pfApp ? h('a', { class: 'pf-hint', href: `#/portfolio/${pfApp.id}`, style: 'margin:0' }, 'Manage in Portfolio →') : ''),
      grid);
  }

  function field(label, value, onInput, max, rtl) {
    const input = h('input', { type: 'text', value: value || '', maxlength: String(max) });
    if (rtl) input.dir = 'rtl';
    input.addEventListener('input', () => onInput(input.value));
    return h('div', { class: 'field' }, h('label', {}, label), input);
  }

  function area(label, value, onInput, max, rtl) {
    const input = h('textarea', { maxlength: String(max) }, value || '');
    if (rtl) input.dir = 'rtl';
    input.addEventListener('input', () => onInput(input.value));
    return h('div', { class: 'field' }, h('label', {}, label), input);
  }

  function mark() {
    dirty = true;
    const save = editor.querySelector('.ad-apply');
    const revert = editor.querySelector('.ad-revert');
    if (save) { save.disabled = false; save.textContent = 'Apply changes'; }
    if (revert) revert.disabled = false;
  }

  // Detected shape of the file, or a switch to try both shapes before there is one.
  function shapeInfo() {
    const kind = mediaKind(previewFormat, draft);
    if (!kind) return '';
    const url = ((kind === 'video' ? draft.video_url : draft.image_url) || '').trim();
    if (!url) {
      const option = (id, label) => h('button', { class: 'btn btn-sm' + (sampleShape === id ? ' btn-gold' : ' btn-ghost'), type: 'button',
        'aria-pressed': String(sampleShape === id), onclick: () => { sampleShape = id; paintPreview(); } }, label);
      return h('div', { class: 'an-tools' }, option('landscape', 'Landscape'), option('portrait', 'Portrait'));
    }
    const line = h('p', { class: 'pf-hint', role: 'status' }, 'Checking the file…');
    probe(kind, url).then(({ w, h: height }) => {
      const ratio = w / height;
      line.textContent = `${ratio < 0.9 ? 'Portrait' : ratio > 1.1 ? 'Landscape' : 'Square'} ${kind} · ${w} × ${height}`;
    }, () => { line.textContent = `Could not load this ${kind}. Check that the address opens the file itself.`; });
    return line;
  }

  function paintPreview() {
    const stage = document.getElementById('ad-stage');
    if (stage && draft) {
      stage.replaceChildren(previewNode(previewFormat, draft, previewLocale, false, sampleShape));
      editor.querySelector('.ad-shape')?.replaceChildren(shapeInfo());
    }
    document.querySelectorAll('.ad-mini').forEach((mini, i) => {
      const fmt = FORMATS[i];
      if (fmt && draft) mini.replaceChildren(previewNode(fmt.id, draft, previewLocale, true, sampleShape));
    });
  }
  function paintListSoon() {
    const item = list.querySelector('.ad-item.active .ad-item-name');
    if (item && draft) item.childNodes[0].textContent = draft.name || 'Untitled';
  }

  async function saveDraft(btn) {
    if (!draft) return;
    const formats = normalizeFormats(draft.formats);
    if (!formats.length) {
      toast('Could not apply', 'Turn on at least one format.');
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Applying…';
    const payload = {
      active: !!draft.active,
      weight: Math.max(1, Math.min(100, Number(draft.weight) || 1)),
      name: (draft.name || '').trim() || draft.slug,
      formats,
      host_allow: draft.host_allow || [],
      host_deny: draft.host_deny || [],
      headline_en: (draft.headline_en || '').trim(),
      headline_fa: (draft.headline_fa || '').trim(),
      body_en: (draft.body_en || '').trim(),
      body_fa: (draft.body_fa || '').trim(),
      cta_en: (draft.cta_en || '').trim() || 'Get',
      cta_fa: (draft.cta_fa || '').trim() || 'نصب',
      icon_url: (draft.icon_url || '').trim(),
      play_url: (draft.play_url || '').trim(),
      bazaar_url: (draft.bazaar_url || '').trim(),
      app_store_url: (draft.app_store_url || '').trim(),
      web_url: (draft.web_url || '').trim(),
    };
    if ('image_url' in draft || (draft.image_url || '').trim()) {
      payload.image_url = (draft.image_url || '').trim();
    }
    if ('video_url' in draft || (draft.video_url || '').trim()) {
      payload.video_url = (draft.video_url || '').trim();
    }
    const { error } = await sb.from(TABLE).update(payload).eq('id', draft.id);
    if (error) {
      btn.disabled = false;
      btn.textContent = 'Apply changes';
      toast('Could not apply', error.message);
      return;
    }
    toast('Applied', draft.name);
    await load(draft.id);
  }

  function hostOptions() {
    const map = new Map(HOSTS.map((host) => [host.id, host]));
    for (const row of rows) map.set(row.slug, { id: row.slug, name: row.name });
    return [...map.values()];
  }

  load();
}

function clone(row) {
  return {
    ...row,
    formats: normalizeFormats(row.formats),
    host_allow: [...(row.host_allow || [])],
    host_deny: [...(row.host_deny || [])],
  };
}

function normalizeFormats(value) {
  const list = Array.isArray(value) ? value.map(String) : [];
  const known = list.filter((id) => ALL_FORMATS.includes(id));
  return known.length ? known : ALL_FORMATS.slice();
}

function formatMeta(id) {
  return FORMATS.find((f) => f.id === id) || FORMATS[0];
}

function copyOf(row, locale) {
  const fa = locale === 'fa';
  return {
    fa,
    kicker: fa ? 'از ابرک استودیو' : 'From Abrak Studio',
    name: row.name || '',
    headline: (fa && row.headline_fa) || row.headline_en || row.name || 'Headline',
    body: (fa && row.body_fa) || row.body_en || '',
    cta: (fa && row.cta_fa) || row.cta_en || (fa ? 'نصب' : 'Get'),
    icon: row.icon_url || '',
    image: row.image_url || '',
    video: row.video_url || '',
  };
}

function localIconUrl(url) {
  try {
    const parsed = new URL(url, location.href);
    if (parsed.pathname.startsWith('/assets/img/apps/')) {
      return location.origin + parsed.pathname;
    }
  } catch (_) {}
  return '';
}

function iconEl(url, name, large) {
  const wrap = document.createElement('span');
  wrap.className = 'ad-icon' + (large ? ' lg' : '');
  if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.addEventListener('error', () => {
      const local = localIconUrl(url);
      if (local && img.src !== local) {
        img.src = local;
        return;
      }
      wrap.replaceChildren(document.createTextNode((name || 'A').slice(0, 1)));
    });
    wrap.append(img);
  } else {
    wrap.textContent = (name || 'A').slice(0, 1);
  }
  return wrap;
}

// Real size of an image or video, cached by address.
const probes = new Map();
function probe(kind, url) {
  const key = kind + ' ' + url;
  if (!probes.has(key)) {
    probes.set(key, new Promise((resolve, reject) => {
      const el = document.createElement(kind === 'video' ? 'video' : 'img');
      const done = (w, h) => (w && h ? resolve({ w, h }) : reject(new Error('no size')));
      el.addEventListener('error', () => { probes.delete(key); reject(new Error('load failed')); });
      if (kind === 'video') {
        el.preload = 'metadata';
        el.muted = true;
        el.addEventListener('loadedmetadata', () => done(el.videoWidth, el.videoHeight));
      } else {
        el.addEventListener('load', () => done(el.naturalWidth, el.naturalHeight));
      }
      el.src = url;
    }));
  }
  return probes.get(key);
}

// Same rules as the SDKs: portrait fills the full-screen ads, and feed cards
// follow the file but never get taller than 4:5.
function applyShape(root, ratio) {
  root.classList.toggle('portrait', ratio < 0.9);
  root.classList.toggle('fill', ratio < 0.62); // 9:16 fills a phone; 4:5 is shown whole
  root.style.setProperty('--ratio', String(ratio));
  root.style.setProperty('--card-ratio', String(Math.min(2.4, Math.max(0.8, ratio))));
}

function mediaBox(kind, c, mini) {
  const box = document.createElement('div');
  box.className = 'ad-media ad-media-' + kind;
  if (kind === 'video' && c.video && !mini) {
    const vid = document.createElement('video');
    vid.src = c.video;
    if (c.image) vid.poster = c.image;
    vid.autoplay = true;
    vid.muted = true;
    vid.defaultMuted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.setAttribute('playsinline', '');
    vid.setAttribute('muted', '');
    vid.setAttribute('autoplay', '');
    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'ad-mute-btn';
    muteBtn.setAttribute('aria-label', 'Unmute video');
    muteBtn.textContent = '🔇';
    muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      vid.muted = !vid.muted;
      muteBtn.textContent = vid.muted ? '🔇' : '🔊';
      muteBtn.setAttribute('aria-label', vid.muted ? 'Unmute video' : 'Mute video');
      if (vid.paused) vid.play().catch(() => {});
    });
    // Browsers ignore play() until the preview is on the page.
    vid.addEventListener('loadeddata', () => vid.play().catch(() => {}));
    box.append(vid, muteBtn);
    return box;
  }
  if (c.image) {
    const img = document.createElement('img');
    img.src = c.image;
    img.alt = '';
    img.addEventListener('error', () => { img.remove(); });
    box.append(img);
  }
  const badge = document.createElement('span');
  badge.className = 'ad-media-badge';
  if (kind === 'video') {
    badge.textContent = c.video ? '▶ VIDEO' : '▶ Video URL';
  } else {
    badge.textContent = c.image ? 'IMG' : 'Image URL';
  }
  if (kind === 'video' || !c.image) box.append(badge);
  if (kind === 'video') {
    const bar = document.createElement('span');
    bar.className = 'ad-video-bar';
    box.append(bar);
  }
  return box;
}

function previewNode(format, row, locale, mini, sampleShape) {
  const c = copyOf(row, locale);
  const root = document.createElement('div');
  root.className = 'ad-mock ad-mock-' + format + (mini ? ' mini' : '') + (c.fa ? ' fa' : '');
  root.dir = c.fa ? 'rtl' : 'ltr';

  const media = mediaKind(format, row);
  if (media) {
    const url = (media === 'video' ? c.video : c.image).trim();
    applyShape(root, !url && sampleShape === 'portrait' ? 9 / 16 : 16 / 9);
    if (url) probe(media, url).then(({ w, h }) => applyShape(root, w / h), () => {});
  }

  const icon = iconEl(c.icon, c.name);
  const kicker = text('div', 'ad-kicker', c.kicker);
  const headline = text('div', 'ad-headline', c.headline);
  const body = text('div', 'ad-body', c.body);
  const cta = text('span', 'ad-cta', c.cta);

  if (format === 'banner' || format === 'large_banner') {
    root.append(icon, block(kicker, headline, format === 'large_banner' ? body : null), cta);
    return root;
  }
  if (format === 'medium_rectangle') {
    root.append(kicker, icon, headline, body, cta);
    return root;
  }
  if (format === 'native') {
    root.append(icon, block(kicker, text('div', 'ad-headline', c.name || c.headline), body));
    if (!mini) root.append(cta);
    return root;
  }
  if (format === 'image_banner') {
    const rowEl = document.createElement('div');
    rowEl.className = 'ad-media-row';
    rowEl.append(icon, block(kicker, headline));
    if (!mini) rowEl.append(cta);
    root.append(mediaBox('image', c, mini), rowEl);
    return root;
  }
  if (format === 'native_media') {
    const kind = c.video ? 'video' : 'image';
    const rowEl = document.createElement('div');
    rowEl.className = 'ad-media-row';
    rowEl.append(icon, block(kicker, text('div', 'ad-headline', c.name || c.headline), body));
    if (!mini) rowEl.append(cta);
    root.append(mediaBox(kind, c, mini), rowEl);
    return root;
  }

  const isVideo = format === 'video_interstitial' || format === 'rewarded_video';
  const isImage = format === 'image_interstitial';
  const isRewarded = format === 'rewarded' || format === 'rewarded_video';

  const phone = document.createElement('div');
  phone.className = 'ad-phone' + (isVideo || isImage ? ' has-media' : '');
  const top = document.createElement('div');
  top.className = 'ad-phone-top';
  top.append(kicker, text('span', 'ad-close', isRewarded ? '' : '×'));
  const hero = document.createElement('div');
  hero.className = 'ad-phone-hero';
  if (isVideo || isImage) {
    hero.append(mediaBox(isVideo ? 'video' : 'image', c, mini), headline, body);
  } else {
    hero.append(iconEl(c.icon, c.name, true), headline, body);
  }
  const foot = document.createElement('div');
  foot.className = 'ad-phone-foot';
  foot.append(cta);
  if (isRewarded) foot.append(text('div', 'ad-reward', c.fa ? 'پاداش پس از ۵ ثانیه' : 'Reward in 5 s'));
  if (format === 'app_open') top.append(text('span', 'ad-skip', c.fa ? 'رد شدن' : 'Skip'));
  phone.append(top, hero, foot);
  root.append(phone);
  return root;
}

function text(tag, className, value) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = value || '';
  return el;
}

function block(...kids) {
  const el = document.createElement('div');
  el.className = 'ad-copy';
  kids.filter(Boolean).forEach((kid) => el.append(kid));
  return el;
}

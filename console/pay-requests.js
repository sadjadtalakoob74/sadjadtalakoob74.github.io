// Payment requests from studio apps, shown at the top of the Abrak Pay screen.
// Data comes from the `pay-requests` Edge Function: the tickets stay in each app's own project.

import { mascotLoader } from './loader.js?v=ads6';

const REFRESH_MS = 30000;
const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function payRequestsCard({ sb, h, toast }) {
  const err = h('p', { class: 'err', role: 'alert' });
  const body = h('div', {}, mascotLoader('Loading payment requests…'));
  const card = h('div', { class: 'card' },
    h('div', { class: 'an-head', style: 'margin-bottom:12px' },
      h('div', {},
        h('h3', { style: 'margin:0 0 4px' }, 'Payment requests'),
        h('p', { class: 'muted', style: 'margin:0;font-size:13px' },
          'Contact the customer with the price, then approve once you have the money. Approving starts their plan.')),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => load() }, 'Refresh')),
    err, body);

  let busy = false;
  let shown = '';

  async function call(payload) {
    const { data, error } = await sb.functions.invoke('pay-requests', { body: payload });
    if (error) throw error;
    return data;
  }

  async function load() {
    try {
      const { apps } = await call({ action: 'list' });
      err.textContent = apps.filter((a) => a.error).map((a) => `${a.name}: ${a.error}`).join(' · ');
      // Redraw only on a change, so a refresh does not close an open section or drop focus.
      const next = JSON.stringify(apps);
      if (next !== shown) { shown = next; draw(apps); }
    } catch (error) {
      err.textContent = 'Could not load payment requests: ' + (error.message || error);
      if (!shown) body.replaceChildren();
    }
  }

  async function decide(app, ticket, action, buttons) {
    const question = action === 'approve'
      ? `Have you received the payment?\n\nThis starts the ${ticket.plan_label} for this customer.`
      : 'Reject this request?\n\nThe customer can send a new one.';
    if (busy || !confirm(question)) return;
    busy = true;
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const result = await call({ action, app: app.slug, id: ticket.id });
      if (!result.ok) throw new Error(result.message);
      if (action === 'approve') toast('Plan started', `${ticket.plan_label}, until ${when(result.expires_at)}.`);
      else toast('Request rejected', ticket.plan_label);
    } catch (error) {
      toast('Not saved', error.message || String(error));
      buttons.forEach((b) => { b.disabled = false; });
    }
    busy = false;
    await load();
  }

  function row(app, ticket) {
    const buttons = [];
    if (!ticket.reviewed_at) {
      buttons.push(
        h('button', { type: 'button', class: 'btn btn-gold btn-sm', onclick: () => decide(app, ticket, 'approve', buttons) }, 'Approve'),
        h('button', { type: 'button', class: 'btn btn-danger btn-sm', onclick: () => decide(app, ticket, 'reject', buttons) }, 'Reject'));
    }
    return h('div', { style: 'padding:14px 0;border-top:1px solid var(--line)' },
      h('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' },
        h('strong', {}, ticket.plan_label),
        h('span', { class: 'pill', 'data-v': ticket.status === 'approved' ? 'resolved' : ticket.status === 'rejected' ? 'urgent' : 'open' },
          ticket.reviewed_at ? ticket.status : 'waiting'),
        h('span', { class: 'muted', style: 'font-size:13px' },
          `${app.name} · ${ticket.device_role === 'tv' ? 'TV' : 'Phone'} · ${when(ticket.created_at)}`)),
      h('div', { dir: 'auto', style: 'white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0' }, ticket.body),
      ticket.reviewed_at
        ? h('div', { class: 'muted', style: 'font-size:13px' }, `${ticket.reviewed_by} · ${when(ticket.reviewed_at)}`)
        : h('div', { class: 'actions' }, ...buttons));
  }

  function draw(apps) {
    const rows = (key) => apps.flatMap((app) => app[key].map((t) => ({ app, t })));
    const open = rows('open').sort((a, b) => a.t.created_at.localeCompare(b.t.created_at));
    const done = rows('reviewed').sort((a, b) => b.t.reviewed_at.localeCompare(a.t.reviewed_at));
    body.replaceChildren(
      ...(open.length
        ? open.map(({ app, t }) => row(app, t))
        : apps.some((a) => !a.error) ? [h('p', { class: 'muted', style: 'margin:0' }, 'No requests are waiting.')] : []),
      done.length
        ? h('details', { style: 'margin-top:12px' },
          h('summary', { style: 'cursor:pointer;font-weight:800' }, `Reviewed (${done.length})`),
          ...done.map(({ app, t }) => row(app, t)))
        : '');
  }

  load();
  const timer = setInterval(() => {
    if (!card.isConnected) clearInterval(timer);
    else if (!document.hidden && !busy) load();
  }, REFRESH_MS);
  return card;
}

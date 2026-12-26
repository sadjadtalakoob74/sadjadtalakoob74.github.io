// "Say hello" support dialog: send a ticket, then track / reply to it.
// Talks to the Supabase Edge Functions `submit-ticket` and `ticket-status`.
(function () {
  var cfg = window.ABRAK_CONFIG;
  var dlg = document.getElementById('support-dialog');
  if (!cfg || !dlg || !dlg.showModal) return; // links fall back to mailto / #contact

  var $ = function (id) { return document.getElementById(id); };
  var STATUS = { open: 'Open', pending: 'We replied', resolved: 'Resolved', closed: 'Closed' };
  var SERVICES = {
    'abrak-ai': {
      name: 'Abrak AI',
      title: 'Ask about Abrak AI',
      lead: 'Tell us about your app, expected usage, or which AI models you want to integrate.',
      placeholder: 'e.g. Flutter app, need branded AI chat and model routing...'
    },
    'abrak-pay': {
      name: 'Abrak Pay',
      title: 'Ask about Abrak Pay',
      lead: 'Tell us which payment methods you need (Google Play, Cafe Bazaar, or ticket checkout) and your app platform.',
      placeholder: 'e.g. Android app, need Cafe Bazaar (Poolakey) + Google Play checkout...'
    },
    'abrak-ads': {
      name: 'Abrak Ads',
      title: 'Ask about Abrak Ads',
      lead: 'Tell us about your app, audience (English / Persian), and which ad formats you want to run.',
      placeholder: 'e.g. Banner and interstitial placements for a bilingual app...'
    }
  };
  var DEFAULT_TITLE = 'What are you making today?';
  var DEFAULT_LEAD = 'Questions, ideas, bug reports or just a hello. We read everything and reply kindly.';
  var activeService = null;
  var track = { code: '', email: '' };

  function call(fn, payload) {
    return fetch(cfg.supabaseUrl + '/functions/v1/' + fn, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.supabaseAnonKey,
        Authorization: 'Bearer ' + cfg.supabaseAnonKey
      },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data };
      });
    });
  }

  function busy(btn, on, label) {
    btn.disabled = on;
    if (label) btn.textContent = on ? 'Sending…' : label;
  }

  // ----- open / close ----------------------------------------------------
  function applyServiceContext(serviceKey) {
    var dynamic = window.ABRAK_SERVICES && window.ABRAK_SERVICES[serviceKey];
    var svc = serviceKey ? (dynamic || SERVICES[serviceKey] || null) : null;
    activeService = svc;
    var titleEl = $('support-title');
    var leadEl = form.querySelector('.support-lead');
    var wrap = $('sf-service-wrap');
    var input = $('sf-service');
    var topic = $('sf-topic');
    var msg = $('sf-message');
    var btn = form.querySelector('button[type="submit"]');

    if (svc) {
      if (titleEl) titleEl.textContent = svc.title;
      if (leadEl) leadEl.textContent = svc.lead;
      if (wrap) wrap.hidden = false;
      if (input) input.value = svc.name;
      if (topic) topic.value = 'partnership';
      if (msg) msg.placeholder = svc.placeholder;
      if (btn) btn.textContent = 'Ask about ' + svc.name;
    } else {
      if (titleEl) titleEl.textContent = DEFAULT_TITLE;
      if (leadEl) leadEl.textContent = DEFAULT_LEAD;
      if (wrap) wrap.hidden = true;
      if (input) input.value = '';
      if (topic) topic.value = 'general';
      if (msg) msg.placeholder = '';
      if (btn) btn.textContent = 'Send message';
    }
  }

  function openDialog(tab, serviceKey) {
    form.hidden = false;
    $('support-done').hidden = true;
    applyServiceContext(serviceKey || null);
    showTab(tab || 'new');
    if (!dlg.open) dlg.showModal();
    var first = tab === 'track' ? $('tf-code') : $('sf-name');
    setTimeout(function () { first && first.focus(); }, 60);
  }
  document.addEventListener('click', function (e) {
    var opener = e.target.closest && e.target.closest('[data-open-support]');
    if (opener) { e.preventDefault(); openDialog('new', opener.getAttribute('data-service')); return; }
    if (e.target.closest && e.target.closest('[data-support-close]')) dlg.close();
    else if (e.target === dlg) dlg.close();
  });
  if (location.hash === '#hello') openDialog('new');

  // ----- tabs ------------------------------------------------------------
  function showTab(name) {
    var isNew = name === 'new';
    $('tab-new').setAttribute('aria-selected', isNew);
    $('tab-track').setAttribute('aria-selected', !isNew);
    $('panel-new').hidden = !isNew;
    $('panel-track').hidden = isNew;
  }
  $('tab-new').addEventListener('click', function () { showTab('new'); });
  $('tab-track').addEventListener('click', function () { showTab('track'); });

  // ----- new ticket ------------------------------------------------------
  var form = $('support-form');
  function clearErrors() {
    form.querySelectorAll('.field').forEach(function (f) { f.classList.remove('invalid'); });
    form.querySelectorAll('[data-error]').forEach(function (p) { p.textContent = ''; });
    $('support-error').textContent = '';
  }
  function showFieldErrors(fields) {
    Object.keys(fields).forEach(function (k) {
      var p = form.querySelector('[data-error="' + k + '"]');
      if (p) { p.textContent = fields[k]; p.parentElement.classList.add('invalid'); }
    });
    var firstBad = form.querySelector('.field.invalid input, .field.invalid textarea');
    if (firstBad) firstBad.focus();
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    clearErrors();
    var fd = new FormData(form);
    var rawMessage = (fd.get('message') || '').trim();
    var payload = {
      name: (fd.get('name') || '').trim(),
      email: (fd.get('email') || '').trim(),
      topic: fd.get('topic'),
      message: activeService ? ('[Service: ' + activeService.name + ']\n\n' + rawMessage) : rawMessage,
      website: fd.get('website') || '',
      locale: navigator.language || ''
    };
    var local = {};
    if (!payload.name) local.name = 'Please tell us your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) local.email = 'Please enter a valid email address.';
    if (rawMessage.length < 10) local.message = 'Please write at least a few words (10+ characters).';
    if (Object.keys(local).length) { showFieldErrors(local); return; }

    var btn = form.querySelector('button[type="submit"]');
    var submitLabel = activeService ? ('Ask about ' + activeService.name) : 'Send message';
    busy(btn, true, submitLabel);
    call('submit-ticket', payload).then(function (r) {
      if (r.ok && r.data.code) {
        track = { code: r.data.code, email: payload.email };
        if (window.abrakTrack) window.abrakTrack('support_submit', { k: 'ui', l: payload.topic, a: null });
        $('support-code').textContent = r.data.code;
        form.hidden = true;
        $('support-done').hidden = false;
        form.reset();
        return;
      }
      if (r.data && r.data.fields) showFieldErrors(r.data.fields);
      else $('support-error').textContent = (r.data && r.data.message) ||
        'Something went wrong. Please try again, or email abrakstudio@proton.me.';
    }).catch(function () {
      $('support-error').textContent = 'Network problem. Please check your connection and try again.';
    }).then(function () { busy(btn, false, submitLabel); });
  });

  $('support-copy').addEventListener('click', function () {
    var btn = this, code = $('support-code').textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject())
      .then(function () { btn.textContent = 'Copied!'; })
      .catch(function () { btn.textContent = 'Select & copy above'; });
    setTimeout(function () { btn.textContent = 'Copy code'; }, 2000);
  });

  dlg.addEventListener('close', function () {
    // Reset so the next "Say hello" starts fresh.
    form.hidden = false;
    $('support-done').hidden = true;
    clearErrors();
  });

  // ----- track + reply ---------------------------------------------------
  var tform = $('track-form'), rform = $('reply-form');

  function fmt(iso) {
    try {
      return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) { return iso; }
  }
  function renderTicket(data) {
    $('track-code').textContent = data.ticket.code;
    $('track-subject').textContent = data.ticket.subject;
    var pill = $('track-status');
    pill.textContent = STATUS[data.ticket.status] || data.ticket.status;
    pill.setAttribute('data-status', data.ticket.status);
    var list = $('track-thread');
    list.textContent = '';
    data.messages.forEach(function (m) {
      var li = document.createElement('li');
      var team = m.author_type === 'admin';
      li.className = 'msg' + (team ? ' msg--team' : '');
      var meta = document.createElement('div');
      meta.className = 'msg-meta';
      meta.textContent = (team ? 'Abrak Studio' : (m.author_name || 'You')) + ' · ' + fmt(m.created_at);
      var body = document.createElement('div');
      body.className = 'msg-body';
      body.textContent = m.body;
      li.appendChild(meta);
      li.appendChild(body);
      list.appendChild(li);
    });
    tform.hidden = true;
    $('track-result').hidden = false;
    list.scrollTop = list.scrollHeight;
  }

  function lookup(code, email, silent) {
    $('track-error').textContent = '';
    return call('ticket-status', { action: 'lookup', code: code, email: email }).then(function (r) {
      if (r.ok && r.data.ticket) {
        track = { code: code, email: email };
        if (window.abrakTrack && !silent) window.abrakTrack('ticket_lookup', { k: 'ui', a: null });
        renderTicket(r.data);
        return;
      }
      if (!silent) $('track-error').textContent = r.status === 404
        ? 'We could not find a ticket with that code and email. Please check both and try again.'
        : 'Something went wrong. Please try again.';
    }).catch(function () {
      if (!silent) $('track-error').textContent = 'Network problem. Please try again.';
    });
  }

  tform.addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = tform.querySelector('button[type="submit"]');
    btn.disabled = true;
    lookup($('tf-code').value.trim().toUpperCase(), $('tf-email').value.trim(), false)
      .then(function () { btn.disabled = false; });
  });

  rform.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = $('rf-message').value.trim();
    var err = $('reply-error');
    err.textContent = '';
    if (text.length < 2) { err.textContent = 'Write a message first.'; return; }
    var btn = rform.querySelector('button[type="submit"]');
    btn.disabled = true;
    call('ticket-status', { action: 'reply', code: track.code, email: track.email, message: text })
      .then(function (r) {
        if (r.ok && r.data.ticket) { $('rf-message').value = ''; renderTicket(r.data); }
        else err.textContent = (r.data && r.data.message) || 'Could not send your reply. Please try again.';
      })
      .catch(function () { err.textContent = 'Network problem. Please try again.'; })
      .then(function () { btn.disabled = false; });
  });

  $('track-back').addEventListener('click', function () {
    $('track-result').hidden = true;
    tform.hidden = false;
  });

  // After sending a ticket, "Track a ticket" is pre-filled for convenience.
  $('tab-track').addEventListener('click', function () {
    if (track.code && !$('tf-code').value) { $('tf-code').value = track.code; $('tf-email').value = track.email; }
  });
})();

/* Rohan's inbox. Each card: what Kamla asked, exactly what was heard, her own audio, and one-tap actions. */
(() => {
  'use strict';
  const C = window.HaanCommon;
  const esc = C.esc;
  const $list = document.getElementById('list');
  const $live = document.getElementById('live');

  const ICON = { bill_payment: '🧾', mobile_recharge: '📱', payment_to_person: '💸', appointment: '🩺', check_on_me: '🚨', voice_message: '🎙️', unknown: '❓' };
  const FIELD_LABEL = { biller: 'Bill', amount: 'Amount (₹)', due: 'Due', name: 'Pay to', doctor: 'Doctor', day: 'Day', time: 'Time', reason: 'Why' };
  const EDITABLE = { bill_payment: ['amount', 'due'], mobile_recharge: ['amount'], payment_to_person: ['name', 'amount'], appointment: ['doctor', 'day', 'time'] };

  let cards = [];
  const editing = new Set();   // card ids being edited
  const drafts = {};           // id -> {field: value}, kept across live re-renders

  function colour(c) {
    if (c.type === 'voice_message' || c.type === 'unknown' || c.confidence < 0.7) return 'red';
    if (c.confidence < 0.85 || (c.requiresCall && !c.verified)) return 'amber';
    return 'green';
  }

  function fieldsHTML(c) {
    const rows = Object.entries(c.fields || {}).map(([k, v]) => '<dt>' + esc(FIELD_LABEL[k] || k) + '</dt><dd>' + esc(v) + '</dd>').join('');
    return rows ? '<dl>' + rows + '</dl>' : '';
  }

  function editHTML(c) {
    const d = drafts[c.id] || {};
    const inputs = (EDITABLE[c.type] || []).map((k) =>
      '<label>' + esc(FIELD_LABEL[k] || k) + '<input data-field="' + esc(k) + '" data-id="' + c.id + '" value="' + esc(d[k] != null ? d[k] : (c.fields[k] != null ? c.fields[k] : '')) + '"></label>').join('');
    return '<div class="edit">' + inputs + '<div class="actions"><button class="primary" data-act="save" data-id="' + c.id + '">Save</button><button data-act="cancel" data-id="' + c.id + '">Cancel</button></div></div>';
  }

  function actionsHTML(c) {
    const id = c.id;
    if (c.status === 'done') return '<div class="pill green">✔ Done — Kamla has been told</div>';
    if (c.status === 'called') return '<div class="pill amber">📞 You said you would call — Kamla has been told</div><div class="actions"><button data-act="done" data-id="' + id + '">Mark handled</button></div>';
    if (editing.has(id)) return editHTML(c);
    if (c.type === 'check_on_me') {
      return '<div class="actions"><a class="danger" href="tel:+919999999999" data-act="called" data-id="' + id + '">📞 Call her now</a><button data-act="done" data-id="' + id + '">Mark handled</button></div>';
    }
    if (c.type === 'voice_message' || c.type === 'unknown') {
      return '<div class="actions"><a href="tel:+919999999999" data-act="called" data-id="' + id + '">📞 Call her</a><button data-act="done" data-id="' + id + '">Mark handled</button></div>';
    }
    if (c.status === 'approved') {
      return '<div class="mock">Demo step: this is where your UPI app or the booking page would open. No real payment or booking happens in this prototype.</div>' +
        '<div class="actions"><button data-act="open" data-id="' + id + '">Open payment / booking app (demo)</button><button class="primary" data-act="done" data-id="' + id + '">Mark done</button></div>';
    }
    const locked = c.requiresCall && !c.verified;
    return (locked ? '<div class="note">⚠ ' + (c.fields.amount > 5000 ? 'Amount is above ₹5,000' : 'New payee') + ' — call Kamla first, then tap "I called her" to unlock Approve.</div>' : '') +
      '<div class="actions">' +
      '<button class="primary" data-act="approve" data-id="' + id + '"' + (locked ? ' disabled' : '') + '>Approve</button>' +
      '<button data-act="edit" data-id="' + id + '">Edit</button>' +
      '<a href="tel:+919999999999" data-act="called" data-id="' + id + '">📞 Call her</a>' +
      (locked ? '<button data-act="verified" data-id="' + id + '">I called her</button>' : '') + '</div>';
  }

  function cardHTML(c) {
    const col = colour(c);
    const time = new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return '<article class="card ' + col + (c.priority === 'urgent' ? ' urgent' : '') + '" data-card="' + c.id + '">' +
      '<div class="head"><div class="title">' + (ICON[c.type] || '❓') + ' ' + esc(c.summaryEn) + '</div>' +
      '<div><span class="pill ' + col + '">' + (col === 'green' ? 'Clear' : col === 'amber' ? 'Check details' : 'Please listen') + ' · ' + Math.round(c.confidence * 100) + '%</span> <span class="pill">' + esc(time) + '</span></div></div>' +
      fieldsHTML(c) +
      (c.transcript ? '<p class="quote">“' + esc(c.transcript) + '”<br><span class="sub">heard as-is · language: ' + esc(c.language) + '</span></p>' : '') +
      (c.hasAudio ? '<audio controls preload="none" src="/api/cards/' + c.id + '/audio"></audio>' : '') +
      actionsHTML(c) + '</article>';
  }

  function render() {
    const sorted = cards.slice().sort((a, b) => (b.priority === 'urgent') - (a.priority === 'urgent') || new Date(b.createdAt) - new Date(a.createdAt));
    $list.innerHTML = sorted.length ? sorted.map(cardHTML).join('') : '<div class="empty">No requests yet. Ask Kamla to speak, or use Demo controls on her screen.</div>';
  }

  // Do not re-render while Rohan is typing in an edit box; the next update will catch up.
  function typingNow() { const a = document.activeElement; return a && a.tagName === 'INPUT' && $list.contains(a); }

  C.onCards((list) => { cards = list; $live.textContent = '● live'; if (!typingNow()) render(); });

  $list.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.field) (drafts[t.dataset.id] = drafts[t.dataset.id] || {})[t.dataset.field] = t.value;
  });

  $list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const id = b.dataset.id, act = b.dataset.act;
    try {
      if (act === 'edit') { editing.add(id); return render(); }
      if (act === 'cancel') { editing.delete(id); delete drafts[id]; return render(); }
      if (act === 'open') { b.textContent = 'Opened (demo)'; return undefined; }
      if (act === 'save') {
        await C.api('/api/cards/' + id + '/action', { body: { action: 'edit', fields: drafts[id] || {} } });
        editing.delete(id); delete drafts[id];
        return undefined;
      }
      await C.api('/api/cards/' + id + '/action', { body: { action: act } });
    } catch (err) {
      alert(err.body && err.body.error ? err.body.error : 'Something went wrong');
    }
    return undefined;
  });
})();

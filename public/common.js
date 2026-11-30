/* Shared browser helpers: API calls, live updates, spoken output, and an offline send queue. */
window.HaanCommon = (() => {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(path, opts) {
    opts = opts || {};
    const r = await fetch(path, {
      method: opts.body !== undefined ? 'POST' : 'GET',
      headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    if (!r.ok) {
      const err = new Error('HTTP ' + r.status);
      err.status = r.status;
      try { err.body = await r.json(); } catch (e) { /* not json */ }
      throw err;
    }
    return r.json();
  }

  // Live card updates. EventSource reconnects by itself; polling is the fallback.
  function onCards(cb) {
    let poll = null;
    const startPolling = () => {
      if (poll) return;
      poll = setInterval(() => api('/api/cards').then(cb).catch(() => {}), 2000);
    };
    if (!window.EventSource) return startPolling();
    const es = new EventSource('/api/events');
    es.onmessage = (e) => { try { cb(JSON.parse(e.data)); } catch (err) { /* ignore bad frame */ } };
    es.onerror = () => { if (es.readyState === 2) startPolling(); };
    return undefined;
  }

  // Speak with the browser's Hindi voice. Always resolves (some browsers never fire "end").
  function speak(text) {
    return new Promise((resolve) => {
      const cap = Math.min(20000, 1500 + String(text).length * 110);
      const timer = setTimeout(resolve, cap);
      const done = () => { clearTimeout(timer); resolve(); };
      if (!('speechSynthesis' in window)) return setTimeout(done, 600);
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'hi-IN';
        u.rate = 0.85;
        const v = window.speechSynthesis.getVoices().find((x) => /^hi/i.test(x.lang));
        if (v) u.voice = v;
        u.onend = done;
        u.onerror = done;
        window.speechSynthesis.speak(u);
      } catch (e) { done(); }
      return undefined;
    });
  }

  // ---- offline queue (IndexedDB) ----
  function openDb() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('haan-beta', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'qid', autoIncrement: true });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function tx(mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction('queue', mode);
      const req = fn(t.objectStore('queue'));
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = () => reject(t.error);
    });
  }
  const qAdd = (item) => tx('readwrite', (s) => s.add(item));
  const qAll = () => tx('readonly', (s) => s.getAll());
  const qDel = (id) => tx('readwrite', (s) => s.delete(id));

  const blobToDataUrl = (blob) => new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => resolve(null);
    fr.readAsDataURL(blob);
  });

  return { esc, api, onCards, speak, qAdd, qAll, qDel, blobToDataUrl };
})();

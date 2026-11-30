/*
 * Kamla's screen: one big mic button. Everything she hears is also shown on screen.
 * Flow: listen -> check noise/length/confidence -> understand -> read back -> hear "haan"/"nahi" -> send to Rohan.
 */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const I = window.HaanIntent;
  const C = window.HaanCommon;
  const T = I.THRESHOLDS;

  const el = { say: $('#say'), mic: $('#mic'), answer: $('#answer'), badge: $('#badge') };
  const state = { busy: false, retries: 0, noes: 0, cloudSpeech: false };
  const flags = () => ({ noise: $('#simNoise').checked, offline: $('#simOffline').checked });

  // Every line Kamla hears is Hindi (Devanagari) and shown on screen too.
  const LINES = {
    hello: 'नमस्ते कमला जी। बोलने के लिए बड़ा बटन दबाइए।',
    listening: 'सुन रहा हूँ…',
    noise: 'आसपास आवाज़ बहुत है। थोड़ा शांत जगह पर बोलिए।',
    silence: 'मुझे कुछ सुनाई नहीं दिया। बटन दबाकर बोलिए।',
    lowConf: 'आवाज़ साफ़ नहीं आई। कृपया फिर से बोलिए।',
    misheard: 'मुझे पूरी तरह समझ नहीं आया। आपकी आवाज़ रोहन को भेज रहा हूँ।',
    askSend: ' रोहन को भेज दूँ? हाँ बोलिए या नहीं।',
    yesNo: 'हाँ या नहीं बोलिए।',
    sent: 'ठीक है, रोहन को भेज दिया।',
    again: 'ठीक है, फिर से बोलिए।',
    health: 'मैं रोहन को अभी बता रहा हूँ। ज़रूरत हो तो 112 दबाइए।',
    offline: 'नेटवर्क नहीं है। आपका संदेश फ़ोन में रखा है, नेटवर्क आते ही चला जाएगा।',
  };

  const talk = (text) => { el.say.textContent = text; return C.speak(text); };
  const show = (text) => { el.say.textContent = text; };
  const wordCount = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  // ---------- recording ----------
  // Records audio, measures how noisy it was, and listens with the browser's Hindi speech recognition.
  async function capture() {
    const out = { transcript: '', confidence: null, snr: null, speechMs: 0, audio: null };
    const chunks = [], frames = [];
    let stream = null, ctx = null, analyser = null, buf = null, mr = null, rec = null, iv = null;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { /* no mic allowed */ }
    if (stream) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      buf = new Float32Array(analyser.fftSize);
      try { mr = new MediaRecorder(stream); mr.ondataavailable = (e) => e.data.size && chunks.push(e.data); mr.start(); } catch (e) { mr = null; }
    }
    const srPromise = SR ? new Promise((resolve) => {
      rec = new SR();
      rec.lang = 'hi-IN'; rec.interimResults = false; rec.maxAlternatives = 1; rec.continuous = false;
      rec.onresult = (e) => resolve({ transcript: e.results[0][0].transcript, confidence: e.results[0][0].confidence });
      rec.onerror = () => resolve(null);
      rec.onend = () => resolve(null);
      try { rec.start(); } catch (e) { resolve(null); }
    }) : null;

    // Stop 2 seconds after she stops talking, or after 30 seconds.
    const silenceDone = new Promise((resolve) => {
      const t0 = performance.now();
      let heard = false, lastVoice = 0;
      iv = setInterval(() => {
        const now = performance.now();
        if (analyser) {
          analyser.getFloatTimeDomainData(buf);
          let s = 0;
          for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
          const rms = Math.sqrt(s / buf.length);
          frames.push(rms);
          if (rms > 0.02) { heard = true; lastVoice = now; }
        }
        if ((heard && now - lastVoice > 2000) || now - t0 > 30000 || (!analyser && !SR)) { clearInterval(iv); resolve(); }
      }, 50);
    });

    const racers = [silenceDone.then(() => ({ silence: true }))];
    if (srPromise) racers.push(srPromise.then((r) => ({ sr: r })));
    const first = await Promise.race(racers);
    let sr = first.sr || null;
    if (first.silence && srPromise) {
      try { rec.stop(); } catch (e) { /* already stopped */ }
      sr = await Promise.race([srPromise, new Promise((r) => setTimeout(() => r(null), 3000))]);
    }
    clearInterval(iv);
    try { rec && rec.abort(); } catch (e) { /* ignore */ }
    if (mr && mr.state !== 'inactive') { const stopped = new Promise((r) => { mr.onstop = r; }); mr.stop(); await stopped; }
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (ctx) ctx.close();

    if (frames.length >= 20) {
      const sorted = frames.slice().sort((a, b) => a - b);
      const floor = sorted[Math.floor(sorted.length * 0.1)], peak = sorted[Math.floor(sorted.length * 0.9)];
      out.snr = 20 * Math.log10((peak + 1e-4) / (floor + 1e-4));
      out.speechMs = frames.filter((v) => v > 0.02).length * 50;
    }
    if (chunks.length) out.audio = await C.blobToDataUrl(new Blob(chunks, { type: (mr && mr.mimeType) || 'audio/webm' }));
    if (sr && sr.transcript) { out.transcript = sr.transcript; out.confidence = sr.confidence || 0.85; }
    else if (!SR && state.cloudSpeech && out.audio) {
      try {
        const r = await fetch('/api/transcribe', { method: 'POST', headers: { 'Content-Type': (mr && mr.mimeType) || 'audio/webm' }, body: await (await fetch(out.audio)).blob() });
        if (r.ok) { const d = await r.json(); out.transcript = d.transcript; out.confidence = 0.85; }
      } catch (e) { /* fall through to "could not hear" */ }
    }
    return out;
  }

  // Listens for a short "haan" / "nahi". The two big buttons always work too.
  function listenAnswer(ms) {
    return new Promise((resolve) => {
      if (!SR) return resolve(null);
      const rec = new SR();
      let done = false;
      const fin = (v) => { if (!done) { done = true; try { rec.abort(); } catch (e) { /* ignore */ } resolve(v); } };
      rec.lang = 'hi-IN'; rec.continuous = false; rec.maxAlternatives = 1;
      rec.onresult = (e) => fin(e.results[0][0].transcript);
      rec.onerror = () => fin(null);
      rec.onend = () => fin(null);
      setTimeout(() => fin(null), ms || 7000);
      try { rec.start(); } catch (e) { fin(null); }
      return undefined;
    });
  }

  function askYesNo() {
    el.answer.hidden = false;
    return new Promise((resolve) => {
      let finished = false, voiceTries = 0;
      const finish = (v) => { if (!finished) { finished = true; el.answer.hidden = true; resolve(v); } };
      $('#yes').onclick = () => finish('yes');
      $('#no').onclick = () => finish('no');
      (async function loop() {
        while (!finished && voiceTries < 2) {
          voiceTries++;
          const heard = await listenAnswer();
          if (finished) return;
          const a = heard ? I.answer(heard) : null;
          if (a) return finish(a);
          if (heard && voiceTries < 2) await talk(LINES.yesNo);   // ask once more, then buttons only
        }
        return undefined;
      })();
    });
  }

  // ---------- sending (with offline queue) ----------
  const isOffline = () => flags().offline || !navigator.onLine;

  async function deliver(payload) {
    if (!isOffline()) {
      try { await C.api('/api/cards', { body: payload }); return 'sent'; } catch (e) { if (e.status) throw e; }
    }
    await C.qAdd(payload);
    return 'queued';
  }

  function showBadge(kind) {
    el.badge.hidden = false;
    el.badge.className = 'badge ' + (kind === 'queued' ? 'wait' : 'ok');
    el.badge.textContent = kind === 'queued' ? '⏳ भेजने के लिए रुका है (waiting to send)' : '✔ भेज दिया';
  }

  async function flushQueue() {
    if (isOffline()) return;
    const items = await C.qAll().catch(() => []);
    for (const it of items) {
      const { qid, ...payload } = it;
      try { await C.api('/api/cards', { body: payload }); await C.qDel(qid); } catch (e) { return; }
    }
    if (items.length) { showBadge('sent'); await talk(LINES.sent); }
  }

  async function sendCard(payload, spoken) {
    const r = await deliver(payload);
    if (r === 'queued') { showBadge('queued'); await talk(LINES.offline); return; }
    showBadge('sent');
    await talk(spoken || LINES.sent);
  }

  function voiceMessage(reason, utt) {
    return { type: 'voice_message', fields: { reason }, transcript: utt.transcript || '', language: I.detectLanguage(utt.transcript), confidence: 0, audio: utt.audio };
  }

  // ---------- the conversation ----------
  async function fail(kind, utt) {
    // Misheard intent goes straight to Rohan as a voice message. Noise, silence and unclear audio get 2 retries first.
    if (kind === 'misheard' || state.retries >= 2) {
      state.retries = 0;
      await talk(LINES.misheard);
      await sendCard(voiceMessage(kind === 'misheard' ? 'misheard' : kind, utt), LINES.sent);
      return;
    }
    state.retries++;
    await talk({ noise: LINES.noise, silence: LINES.silence, lowConf: LINES.lowConf }[kind]);
    await listen();
  }

  async function handle(utt) {
    const f = flags();
    const snr = f.noise ? 4 : utt.snr;
    if (snr != null && snr < T.snrMinDb) return fail('noise', utt);
    const text = (utt.transcript || '').trim();
    if (!text || (utt.speechMs && utt.speechMs < 1000 && wordCount(text) < 2)) return fail('silence', utt);
    const conf = utt.confidence == null ? 0.9 : utt.confidence;
    if (conf < T.sttMin || wordCount(text) < T.minWords) return fail('lowConf', utt);

    const intent = await C.api('/api/parse', { body: { text, sttConfidence: conf } });
    const base = { transcript: text, language: intent.language, audio: utt.audio };

    if (intent.type === 'check_on_me') {         // health worry: no read-back, tell Rohan now
      state.retries = 0;
      await sendCard({ ...base, type: 'check_on_me', fields: {}, confidence: intent.confidence }, LINES.health);
      return;
    }
    if (intent.type === 'unknown' || intent.confidence < T.intentMin) return fail('misheard', utt);

    state.retries = 0;
    await talk('मैंने समझा: ' + intent.readbackHi + '।' + LINES.askSend);
    const a = await askYesNo();
    if (a === 'yes') {
      state.noes = 0;
      await sendCard({ ...base, type: intent.type, fields: intent.fields, confidence: intent.confidence }, LINES.sent);
    } else if (state.noes >= 2) {
      state.noes = 0;
      await talk(LINES.misheard);
      await sendCard(voiceMessage('misheard', utt), LINES.sent);
    } else {
      state.noes++;
      await talk(LINES.again);
      await listen();
    }
  }

  async function listen() {
    el.mic.classList.add('listening');
    show(LINES.listening);
    let utt;
    try { utt = await capture(); } finally { el.mic.classList.remove('listening'); }
    await handle(utt);
  }

  async function guarded(fn) {
    if (state.busy) return;
    state.busy = true;
    el.mic.disabled = true;
    try { await fn(); } catch (e) { show('कुछ गड़बड़ हो गई। फिर से कोशिश कीजिए।'); console.error(e); } finally {
      state.busy = false;
      el.mic.disabled = false;
    }
  }

  el.mic.addEventListener('click', () => guarded(async () => { state.retries = 0; state.noes = 0; el.badge.hidden = true; await listen(); }));

  // ---------- demo controls (same pipeline as speech) ----------
  const TESTS = [
    ['1. Bijli bill', 'Beta, bijli ka bill bhar dena, last date shayad kal hai.', 0.9],
    ['2. Dr. Sharma Thursday', 'Thursday ko Dr. Sharma se milna hai.', 0.9],
    ['3. Mobile recharge ₹500', 'Mobile ka recharge kara do, paanch sau ka.', 0.9],
    ['4. ₹8,000 to Pappu (risky)', 'Mujhe aath hazaar Pappu ko bhejne hain.', 0.9],
    ['5. Not feeling well', 'Aaj tabiyat theek nahi lag rahi.', 0.9],
    ['6. Noisy / garbled clip', 'kkhh bzzz hai', 0.5],
  ];
  const runText = (text, conf, noisy) => guarded(async () => {
    $('#demo').open = false;               // keep the panel from covering the haan / nahi buttons
    state.retries = 0; state.noes = 0; el.badge.hidden = true;
    await handle({ transcript: text, confidence: conf, snr: noisy ? 4 : null, speechMs: 2500, audio: null });
  });
  TESTS.forEach(([label, text, conf], i) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => runText(text, conf, i === 5);
    $('#tests').appendChild(b);
  });
  $('#typedGo').onclick = () => { const v = $('#typed').value.trim(); if (v) { runText(v, 0.9, false); $('#typed').value = ''; } };
  $('#typed').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#typedGo').click(); });
  $('#reset').onclick = async () => { await C.api('/api/reset', { body: {} }); localStorage.removeItem('announced'); el.badge.hidden = true; show(LINES.hello); };
  $('#simOffline').addEventListener('change', flushQueue);
  window.addEventListener('online', flushQueue);
  setInterval(flushQueue, 4000);

  // ---------- what Rohan did ----------
  let announced = new Set(JSON.parse(localStorage.getItem('announced') || '[]'));
  let first = true;
  C.onCards(async (cards) => {
    const fresh = [];
    for (const c of cards) {
      const msg = I.announceHi(c);
      const key = c.id + ':' + c.status;
      if (!msg || announced.has(key)) continue;
      announced.add(key);
      if (!first) fresh.push(msg);
    }
    first = false;
    localStorage.setItem('announced', JSON.stringify([...announced]));
    for (const m of fresh) await talk(m);
  });

  C.api('/api/status').then((s) => {
    state.cloudSpeech = s.cloudSpeech;
    $('#cloud').textContent = 'Cloud speech: ' + (s.cloudSpeech ? 'on (Sarvam)' : 'key not set, using browser speech');
  }).catch(() => { $('#cloud').textContent = 'Cloud speech: unknown'; });
  if (!SR) show('यह ब्राउज़र आवाज़ पहचान नहीं सकता। Demo controls में लिखकर आज़माइए।');
})();

'use strict';
/*
 * Haan Beta server. Plain Node (no npm dependencies) so it starts with one command and no secret keys.
 *  - serves the two screens (/kamla and /rohan)
 *  - keeps "action cards" in memory and pushes changes to both screens (server-sent events)
 *  - /api/transcribe forwards audio to Sarvam only if SARVAM_API_KEY is set; otherwise says "key not set"
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Intent = require('./public/intent.js');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8',
};
const CARD_TYPES = new Set(['bill_payment', 'mobile_recharge', 'payment_to_person', 'appointment', 'check_on_me', 'voice_message', 'unknown']);
const AUDIO_LIMIT = 8 * 1024 * 1024;

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = AUDIO_LIMIT) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch (e) { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

function parseDataUrl(s) {
  const m = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/s.exec(String(s || ''));
  return m ? { type: m[1], buf: Buffer.from(m[2], 'base64') } : null;
}

// Optional cloud speech-to-text. Needs SARVAM_API_KEY. Check docs.sarvam.ai for the current model name and
// set SARVAM_MODEL if it has changed. The demo works without this (browser speech or the typed box).
async function transcribeSarvam(buf, mime) {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime || 'audio/webm' }), 'audio.webm');
  form.append('model', process.env.SARVAM_MODEL || 'saaras:v3');
  form.append('language_code', 'unknown');
  const r = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST', headers: { 'api-subscription-key': process.env.SARVAM_API_KEY }, body: form,
  });
  if (!r.ok) throw Object.assign(new Error('Speech service error ' + r.status), { status: 502 });
  const data = await r.json();
  return { transcript: data.transcript || '', language: data.language_code || null };
}

function createApp() {
  const cards = [];                       // oldest first
  const audio = new Map();                // card id -> { type, buf }
  const knownPayees = new Set(['rohan']); // anyone else is a "new payee" until Rohan has paid them once
  const clients = new Set();

  const publicCard = (c) => ({ ...c, hasAudio: audio.has(c.id) });
  const snapshot = () => cards.map(publicCard);
  function broadcast() {
    const msg = 'data: ' + JSON.stringify(snapshot()) + '\n\n';
    for (const res of clients) res.write(msg);
  }

  function needsCallFirst(type, fields) {
    if (type !== 'payment_to_person') return false;
    const isNew = !knownPayees.has(String(fields.name || '').toLowerCase());
    return isNew || (fields.amount || 0) > Intent.RISK_LIMIT;
  }

  function createCard(body) {
    const type = CARD_TYPES.has(body.type) ? body.type : 'unknown';
    const fields = body.fields && typeof body.fields === 'object' ? body.fields : {};
    const now = new Date().toISOString();
    const card = {
      id: crypto.randomBytes(6).toString('hex'),
      type,
      fields,
      transcript: String(body.transcript || '').slice(0, 1000),
      language: String(body.language || 'unknown').slice(0, 20),
      confidence: Math.max(0, Math.min(1, Number(body.confidence) || 0)),
      summaryEn: Intent.describe({ type, fields }).summaryEn,
      status: 'pending',               // pending | edited | approved | done | called
      requiresCall: needsCallFirst(type, fields),
      verified: false,                 // Rohan tapped "I called her"
      priority: type === 'check_on_me' ? 'urgent' : type === 'voice_message' || type === 'unknown' ? 'review' : 'normal',
      createdAt: now,
      updatedAt: now,
    };
    const a = parseDataUrl(body.audio);
    if (a && a.buf.length) audio.set(card.id, a);
    cards.push(card);
    return card;
  }

  function act(card, action, body) {
    const stamp = () => { card.updatedAt = new Date().toISOString(); };
    switch (action) {
      case 'verified': card.verified = true; break;
      case 'edit': {
        const f = body.fields && typeof body.fields === 'object' ? body.fields : {};
        for (const [k, v] of Object.entries(f)) card.fields[k] = k === 'amount' ? Number(v) || 0 : String(v).slice(0, 80);
        card.summaryEn = Intent.describe(card).summaryEn;
        card.requiresCall = needsCallFirst(card.type, card.fields);
        card.status = 'edited';
        break;
      }
      case 'approve':
        if (card.requiresCall && !card.verified) throw Object.assign(new Error('Call her first'), { status: 409 });
        card.status = 'approved';
        break;
      case 'done':
        if (card.requiresCall && !card.verified) throw Object.assign(new Error('Call her first'), { status: 409 });
        card.status = 'done';
        if (card.type === 'payment_to_person' && card.fields.name) knownPayees.add(String(card.fields.name).toLowerCase());
        break;
      case 'called': card.status = 'called'; break;
      default: throw Object.assign(new Error('Unknown action'), { status: 400 });
    }
    stamp();
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    const method = req.method;

    if (p === '/api/status' && method === 'GET') {
      return json(res, 200, { ok: true, cloudSpeech: Boolean(process.env.SARVAM_API_KEY), cards: cards.length });
    }
    if (p === '/api/events' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      res.write('data: ' + JSON.stringify(snapshot()) + '\n\n');
      clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return undefined;
    }
    if (p === '/api/cards' && method === 'GET') return json(res, 200, snapshot());
    if (p === '/api/parse' && method === 'POST') {
      const b = await readJson(req);
      return json(res, 200, Intent.parse(String(b.text || ''), { sttConfidence: typeof b.sttConfidence === 'number' ? b.sttConfidence : undefined }));
    }
    if (p === '/api/cards' && method === 'POST') {
      const card = createCard(await readJson(req));
      broadcast();
      return json(res, 201, publicCard(card));
    }
    if (p === '/api/reset' && method === 'POST') {
      cards.length = 0; audio.clear(); knownPayees.clear(); knownPayees.add('rohan');
      broadcast();
      return json(res, 200, { ok: true });
    }
    if (p === '/api/transcribe' && method === 'POST') {
      if (!process.env.SARVAM_API_KEY) return json(res, 501, { error: 'key_not_set', message: 'SARVAM_API_KEY is not set. Using browser speech instead.' });
      const buf = await readBody(req);
      return json(res, 200, await transcribeSarvam(buf, req.headers['content-type']));
    }
    let m = /^\/api\/cards\/([a-f0-9]+)\/audio$/.exec(p);
    if (m && method === 'GET') {
      const a = audio.get(m[1]);
      if (!a) return json(res, 404, { error: 'no_audio' });
      res.writeHead(200, { 'Content-Type': a.type, 'Content-Length': a.buf.length });
      return res.end(a.buf);
    }
    m = /^\/api\/cards\/([a-f0-9]+)\/action$/.exec(p);
    if (m && method === 'POST') {
      const card = cards.find((c) => c.id === m[1]);
      if (!card) return json(res, 404, { error: 'not_found' });
      const b = await readJson(req);
      act(card, b.action, b);
      broadcast();
      return json(res, 200, publicCard(card));
    }

    // static files
    if (method !== 'GET') return json(res, 404, { error: 'not_found' });
    const pretty = { '/': 'index.html', '/kamla': 'kamla.html', '/rohan': 'rohan.html' };
    const rel = pretty[p] || decodeURIComponent(p).replace(/^\/+/, '');
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) return json(res, 403, { error: 'forbidden' });
    fs.readFile(file, (err, data) => {
      if (err) return json(res, 404, { error: 'not_found' });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
    return undefined;
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (!res.headersSent) json(res, e.status || 500, { error: e.message || 'server_error' });
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, '0.0.0.0', () => {
    console.log('Haan Beta running on http://localhost:' + port);
    console.log('  Kamla: http://localhost:' + port + '/kamla   Rohan: http://localhost:' + port + '/rohan');
    console.log('  Cloud speech (Sarvam): ' + (process.env.SARVAM_API_KEY ? 'enabled' : 'key not set (browser speech and typed box still work)'));
  });
}

module.exports = { createApp };

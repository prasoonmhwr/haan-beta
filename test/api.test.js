'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server.js');

let server, base;
test.before(async () => {
  delete process.env.SARVAM_API_KEY;
  server = createApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.closeAllConnections && server.closeAllConnections(); server.close(); });

const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('starts and serves the main screens with no keys', async () => {
  for (const p of ['/', '/kamla', '/rohan']) assert.equal((await fetch(base + p)).status, 200, p);
  const s = await (await fetch(base + '/api/status')).json();
  assert.equal(s.cloudSpeech, false);
});

test('cloud speech says "key not set" instead of failing', async () => {
  const r = await fetch(base + '/api/transcribe', { method: 'POST', body: 'x' });
  assert.equal(r.status, 501);
  assert.equal((await r.json()).error, 'key_not_set');
});

test('path traversal is blocked', async () => {
  const r = await fetch(base + '/..%2Fserver.js');
  assert.ok([403, 404].includes(r.status));
});

test('bill card: approve -> done', async () => {
  const c = await (await post('/api/cards', { type: 'bill_payment', fields: { biller: 'electricity', due: 'tomorrow' }, transcript: 'bijli ka bill', confidence: 0.9 })).json();
  assert.equal(c.requiresCall, false);
  assert.equal(c.priority, 'normal');
  assert.equal((await (await post('/api/cards/' + c.id + '/action', { action: 'approve' })).json()).status, 'approved');
  assert.equal((await (await post('/api/cards/' + c.id + '/action', { action: 'done' })).json()).status, 'done');
});

test('new payee and large amounts need "I called her" before approval', async () => {
  const c = await (await post('/api/cards', { type: 'payment_to_person', fields: { name: 'Pappu', amount: 8000 }, transcript: 'x', confidence: 0.9 })).json();
  assert.equal(c.requiresCall, true);
  assert.equal((await post('/api/cards/' + c.id + '/action', { action: 'approve' })).status, 409);
  await post('/api/cards/' + c.id + '/action', { action: 'verified' });
  assert.equal((await post('/api/cards/' + c.id + '/action', { action: 'approve' })).status, 200);
  await post('/api/cards/' + c.id + '/action', { action: 'done' });
  // Pappu is now a known payee; a small follow-up payment no longer needs a call
  const c2 = await (await post('/api/cards', { type: 'payment_to_person', fields: { name: 'Pappu', amount: 500 }, transcript: 'x', confidence: 0.9 })).json();
  assert.equal(c2.requiresCall, false);
  // ...but a large one still does
  const c3 = await (await post('/api/cards', { type: 'payment_to_person', fields: { name: 'Pappu', amount: 6000 }, transcript: 'x', confidence: 0.9 })).json();
  assert.equal(c3.requiresCall, true);
});

test('editing an amount re-checks the risk rule', async () => {
  const c = await (await post('/api/cards', { type: 'payment_to_person', fields: { name: 'Rohan', amount: 9000 }, transcript: 'x', confidence: 0.9 })).json();
  assert.equal(c.requiresCall, true);
  const e = await (await post('/api/cards/' + c.id + '/action', { action: 'edit', fields: { amount: '900' } })).json();
  assert.equal(e.requiresCall, false);
  assert.equal(e.status, 'edited');
  assert.match(e.summaryEn, /₹900/);
});

test('health card is urgent; voice message cards need review; audio is served', async () => {
  const h = await (await post('/api/cards', { type: 'check_on_me', fields: {}, transcript: 'tabiyat theek nahi', confidence: 0.95 })).json();
  assert.equal(h.priority, 'urgent');
  const audio = 'data:audio/webm;base64,' + Buffer.from('fake-audio').toString('base64');
  const v = await (await post('/api/cards', { type: 'voice_message', fields: { reason: 'noise' }, transcript: '', confidence: 0, audio })).json();
  assert.equal(v.priority, 'review');
  assert.equal(v.hasAudio, true);
  const a = await fetch(base + '/api/cards/' + v.id + '/audio');
  assert.equal(a.status, 200);
  assert.equal(await a.text(), 'fake-audio');
});

test('bad input is rejected cleanly', async () => {
  const r = await fetch(base + '/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
  assert.equal(r.status, 400);
  const c = await (await post('/api/cards', { type: 'bill_payment', fields: {}, transcript: '', confidence: 1 })).json();
  assert.equal((await post('/api/cards/' + c.id + '/action', { action: 'explode' })).status, 400);
  assert.equal((await post('/api/cards/ffffffffffff/action', { action: 'done' })).status, 404);
});

test('parse endpoint matches the shared logic and reset clears cards', async () => {
  const p = await (await post('/api/parse', { text: 'Mobile ka recharge kara do, paanch sau ka.', sttConfidence: 0.9 })).json();
  assert.equal(p.type, 'mobile_recharge');
  assert.equal(p.fields.amount, 500);
  await post('/api/reset', {});
  assert.equal((await (await fetch(base + '/api/cards')).json()).length, 0);
});

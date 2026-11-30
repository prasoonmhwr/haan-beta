'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../public/intent.js');

test('spoken amounts in Hinglish and Devanagari', () => {
  assert.equal(I.parseAmount('paanch sau ka'), 500);
  assert.equal(I.parseAmount('dhai sau'), 250);
  assert.equal(I.parseAmount('dedh sau'), 150);
  assert.equal(I.parseAmount('sadhe teen sau'), 350);
  assert.equal(I.parseAmount('aath hazaar'), 8000);
  assert.equal(I.parseAmount('do hazaar paanch sau'), 2500);
  assert.equal(I.parseAmount('पाँच सौ रुपये'), 500);
  assert.equal(I.parseAmount('ढाई सौ'), 250);
  assert.equal(I.parseAmount('₹250'), 250);
  assert.equal(I.parseAmount('२०० रुपये'), 200);
});

test('"do" as a verb is not a number, and times are not amounts', () => {
  assert.equal(I.parseAmount('recharge kara do'), null);
  assert.equal(I.parseAmount('kara do paanch sau ka'), 500);
  assert.equal(I.parseAmount('Thursday ko 4 baje'), null);
});

test('test case 1: bijli bill, amount missing, due tomorrow', () => {
  const r = I.parse('Beta, bijli ka bill bhar dena, last date shayad kal hai.');
  assert.equal(r.type, 'bill_payment');
  assert.equal(r.fields.biller, 'electricity');
  assert.equal(r.fields.due, 'tomorrow');
  assert.equal(r.fields.amount, undefined);
  assert.ok(r.flags.includes('amount_missing'));
  assert.match(r.summaryEn, /check the bill/);
  assert.match(r.readbackHi, /बिजली का बिल/);
  assert.ok(r.confidence >= 0.7);
});

test('test case 2: appointment with Dr. Sharma on Thursday', () => {
  const r = I.parse('Thursday ko Dr. Sharma se milna hai.');
  assert.equal(r.type, 'appointment');
  assert.equal(r.fields.doctor, 'Dr. Sharma');
  assert.equal(r.fields.day, 'thursday');
  assert.match(r.readbackHi, /गुरुवार को डॉक्टर Sharma से मिलना है/);
});

test('test case 3: mobile recharge of 500', () => {
  const r = I.parse('Mobile ka recharge kara do, paanch sau ka.');
  assert.equal(r.type, 'mobile_recharge');
  assert.equal(r.fields.amount, 500);
});

test('test case 4: 8,000 to Pappu is a payment and flagged high amount', () => {
  const r = I.parse('Mujhe aath hazaar Pappu ko bhejne hain.');
  assert.equal(r.type, 'payment_to_person');
  assert.equal(r.fields.name, 'Pappu');
  assert.equal(r.fields.amount, 8000);
  assert.ok(r.flags.includes('high_amount'));
});

test('test case 5: health worry', () => {
  assert.equal(I.parse('Aaj tabiyat theek nahi lag rahi.').type, 'check_on_me');
  assert.equal(I.parse('मुझे सीने में दर्द हो रहा है').type, 'check_on_me');
  assert.equal(I.parse('तबियत ठीक नहीं है').type, 'check_on_me');
});

test('Devanagari bill and recharge requests', () => {
  const bill = I.parse('बिजली का बिल भर देना, आखिरी तारीख कल है');
  assert.equal(bill.type, 'bill_payment');
  assert.equal(bill.fields.biller, 'electricity');
  assert.equal(I.parse('रिचार्ज करा दो पाँच सौ का').fields.amount, 500);
});

test('garbled text is unknown and low confidence', () => {
  const r = I.parse('kkhh bzzz hai', { sttConfidence: 0.5 });
  assert.equal(r.type, 'unknown');
  assert.ok(r.confidence < I.THRESHOLDS.intentMin);
});

test('payment with no amount is not trusted', () => {
  const r = I.parse('Pappu ko paise bhej do');
  assert.equal(r.type, 'payment_to_person');
  assert.ok(r.confidence < I.THRESHOLDS.intentMin);
});

test('Hindi number words for read-back', () => {
  assert.equal(I.hindiNumber(250), 'दो सौ पचास');
  assert.equal(I.hindiNumber(8000), 'आठ हज़ार');
  assert.equal(I.hindiNumber(1500), 'एक हज़ार पाँच सौ');
});

test('yes / no by voice', () => {
  assert.equal(I.answer('haan ji'), 'yes');
  assert.equal(I.answer('हाँ'), 'yes');
  assert.equal(I.answer('theek hai'), 'yes');
  assert.equal(I.answer('nahi'), 'no');
  assert.equal(I.answer('ठीक नहीं'), 'no');
  assert.equal(I.answer('गलत है'), 'no');
  assert.equal(I.answer('kal aana'), null);
});

test('language detection', () => {
  assert.equal(I.detectLanguage('बिजली का बिल'), 'hi');
  assert.equal(I.detectLanguage('bijli ka bill bhar dena'), 'hinglish');
  assert.equal(I.detectLanguage('बिल pay kar do'), 'hinglish');
});

test('what Kamla hears after Rohan acts', () => {
  assert.equal(I.announceHi({ type: 'bill_payment', status: 'done', fields: {} }), 'रोहन ने बिल भर दिया।');
  assert.equal(I.announceHi({ type: 'appointment', status: 'done', fields: { doctor: 'Dr. Sharma' } }), 'रोहन ने डॉक्टर Sharma का समय बुक कर दिया।');
  assert.equal(I.announceHi({ type: 'bill_payment', status: 'called', fields: {} }), 'रोहन आपको फ़ोन करेंगे।');
  assert.equal(I.announceHi({ type: 'bill_payment', status: 'pending', fields: {} }), '');
});

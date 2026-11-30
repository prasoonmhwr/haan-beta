/*
 * Haan Beta - intent understanding for Hindi / Hinglish voice requests.
 * Pure rules, no network and no API keys. Runs in Node (server, tests) and in the browser.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HaanIntent = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RISK_LIMIT = 5000;          // payments above this need Rohan to call first
  const THRESHOLDS = { sttMin: 0.6, intentMin: 0.7, minWords: 3, snrMinDb: 10 };
  const DEVA_DIGITS = '०१२३४५६७८९';

  // ---------- text normalisation ----------
  function normalize(s, keepCase) {
    const t = String(s || '')
      .normalize('NFD')
      .replace(/़/g, '')            // drop nukta: ज़ -> ज, ढ़ -> ढ
      .replace(/ँ/g, 'ं')      // chandrabindu -> anusvara: पाँच -> पांच
      .normalize('NFC')
      .replace(/[०-९]/g, (d) => String(DEVA_DIGITS.indexOf(d)))
      .replace(/₹/g, ' rs ')
      .replace(/[.,!?।"'’:;()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return keepCase ? t : t.toLowerCase();
  }

  function hasWord(norm, words) {
    const padded = ' ' + norm + ' ';
    return words.some((w) => padded.includes(' ' + w + ' '));
  }
  function hasStem(tokens, stems) {
    return tokens.some((t) => stems.some((s) => t.startsWith(s)));
  }

  // ---------- spoken numbers (Hindi and Hinglish) ----------
  const NUM = {
    ek: 1, 'एक': 1, do: 2, 'दो': 2, teen: 3, tin: 3, 'तीन': 3, char: 4, chaar: 4, 'चार': 4,
    paanch: 5, panch: 5, paach: 5, 'पांच': 5, chhe: 6, chhah: 6, che: 6, 'छह': 6, 'छे': 6,
    saat: 7, sat: 7, 'सात': 7, aath: 8, ath: 8, 'आठ': 8, nau: 9, 'नौ': 9, das: 10, 'दस': 10,
    bees: 20, 'बीस': 20, tees: 30, 'तीस': 30, chalis: 40, 'चालीस': 40,
    pachas: 50, pachaas: 50, 'पचास': 50,
  };
  const MULT = { sau: 100, 'सौ': 100, hazaar: 1000, hazar: 1000, hajar: 1000, hajaar: 1000, 'हजार': 1000 };
  const FRAC = { dhai: 2.5, dhaai: 2.5, 'ढाई': 2.5, dedh: 1.5, derh: 1.5, 'डेढ': 1.5 };
  const HALF = new Set(['sadhe', 'saadhe', 'साढे']);
  const NOT_AMOUNT_NEXT = new Set(['baje', 'बजे', 'tarikh', 'तारीख', 'date']);

  function evalRun(run) {
    let total = 0, cur = 0, half = false, ok = false;
    for (const it of run) {
      if (it.k === 'unit' || it.k === 'whole') {
        cur += it.v + (half ? 0.5 : 0);
        half = false;
        if (it.digit || it.k === 'whole') ok = true;
      } else if (it.k === 'frac') {
        cur += it.v;
      } else if (it.k === 'half') {
        half = true;
      } else if (it.k === 'mult') {
        total += (cur || 1) * it.v;
        cur = 0;
        ok = true;
      }
    }
    total += cur;
    return ok && total > 0 ? Math.round(total) : null;
  }

  // "paanch sau" -> 500, "dhai sau" -> 250, "aath hazaar" -> 8000, "₹250" -> 250.
  // A bare "do" (as in "kara do") is never an amount: a run must contain sau/hazaar or digits.
  function parseAmount(text) {
    const toks = normalize(text).split(' ').filter(Boolean);
    const runs = [];
    let run = [];
    const flush = () => { if (run.length) runs.push(run); run = []; };
    toks.forEach((t, i) => {
      let item = null;
      if (/^\d+$/.test(t)) {
        if (!NOT_AMOUNT_NEXT.has(toks[i + 1] || '')) {
          const v = Number(t);
          item = { k: v > 99 ? 'whole' : 'unit', v, digit: true };
        }
      } else if (NUM[t] !== undefined) item = { k: 'unit', v: NUM[t] };
      else if (MULT[t]) item = { k: 'mult', v: MULT[t] };
      else if (FRAC[t] !== undefined) item = { k: 'frac', v: FRAC[t] };
      else if (HALF.has(t)) item = { k: 'half' };
      if (!item) { flush(); return; }
      const last = run[run.length - 1];
      const isVal = (x) => x && (x.k === 'unit' || x.k === 'frac' || x.k === 'whole');
      if (isVal(last) && isVal(item)) run = [];     // "do paanch sau": "do" was a verb, restart
      run.push(item);
    });
    flush();
    for (const r of runs) {
      const v = evalRun(r);
      if (v) return v;
    }
    return null;
  }

  // ---------- Hindi number words, for speaking amounts back ----------
  const ONES = ['', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'ग्यारह', 'बारह', 'तेरह',
    'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस', 'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस',
    'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस', 'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस',
    'सैंतीस', 'अड़तीस', 'उनतालीस', 'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चौवालीस', 'पैंतालीस', 'छियालीस',
    'सैंतालीस', 'अड़तालीस', 'उनचास', 'पचास', 'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन',
    'अट्ठावन', 'उनसठ', 'साठ', 'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर',
    'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उनासी', 'अस्सी',
    'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी', 'नब्बे', 'इक्यानवे',
    'बानवे', 'तिरानवे', 'चौरानवे', 'पंचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे'];

  function hindiNumber(n) {
    n = Math.round(Number(n) || 0);
    if (n <= 0) return 'शून्य';
    if (n >= 100000) return String(n);
    const parts = [];
    const th = Math.floor(n / 1000), hu = Math.floor((n % 1000) / 100), rest = n % 100;
    if (th) parts.push(ONES[th] + ' हज़ार');
    if (hu) parts.push(ONES[hu] + ' सौ');
    if (rest) parts.push(ONES[rest]);
    return parts.join(' ');
  }

  // ---------- dates, days, billers ----------
  const DAYS = {
    sunday: ['sunday', 'ravivar', 'ravivaar', 'itwar', 'रविवार'],
    monday: ['monday', 'somvar', 'somwar', 'सोमवार'],
    tuesday: ['tuesday', 'mangalvar', 'mangalwar', 'मंगलवार'],
    wednesday: ['wednesday', 'budhvar', 'budhwar', 'बुधवार'],
    thursday: ['thursday', 'guruvar', 'guruwar', 'brihaspativar', 'vrihaspativar', 'गुरुवार', 'बृहस्पतिवार', 'वीरवार'],
    friday: ['friday', 'shukravar', 'shukrawar', 'शुक्रवार'],
    saturday: ['saturday', 'shanivar', 'shaniwar', 'शनिवार'],
  };
  const DAY_HI = { sunday: 'रविवार', monday: 'सोमवार', tuesday: 'मंगलवार', wednesday: 'बुधवार', thursday: 'गुरुवार', friday: 'शुक्रवार', saturday: 'शनिवार' };
  const REL = { today: ['aaj', 'आज'], tomorrow: ['kal', 'कल'], day_after_tomorrow: ['parso', 'परसों', 'parson'] };
  const REL_HI = { today: 'आज', tomorrow: 'कल', day_after_tomorrow: 'परसों' };
  const BILLERS = [
    ['electricity', ['bijli', 'bijlee', 'बिजली', 'electricity', 'light']],
    ['water', ['paani', 'pani', 'पानी', 'water']],
    ['gas', ['gas', 'गैस', 'cylinder', 'सिलेंडर']],
    ['internet', ['broadband', 'wifi', 'internet', 'इंटरनेट', 'वाईफाई']],
    ['mobile', ['mobile', 'मोबाइल', 'phone', 'फोन']],
  ];
  const BILLER_HI = { electricity: 'बिजली', water: 'पानी', gas: 'गैस', internet: 'इंटरनेट', mobile: 'मोबाइल' };
  const NAME_HI = { 'शर्मा': 'Sharma', 'वर्मा': 'Verma', 'गुप्ता': 'Gupta', 'सिंह': 'Singh', 'मेहता': 'Mehta', 'राव': 'Rao', 'पटेल': 'Patel', 'कुमार': 'Kumar', 'यादव': 'Yadav', 'जोशी': 'Joshi', 'रोहन': 'Rohan' };
  const NAME_STOP = new Set(['se', 'ko', 'ka', 'ke', 'ki', 'ne', 'hai', 'से', 'को', 'का', 'के', 'की', 'ने', 'है', 'ji', 'जी']);

  function findDay(toks) {
    for (const [day, names] of Object.entries(DAYS)) if (toks.some((t) => names.includes(t))) return day;
    return null;
  }
  function findRelative(toks) {
    for (const [k, names] of Object.entries(REL)) if (toks.some((t) => names.includes(t))) return k;
    return null;
  }
  function findTime(norm) {
    const m = norm.match(/(\d{1,2})\s*(?:baje|बजे)/);
    if (!m) return null;
    const evening = /\b(shaam|sham)\b|शाम|दोपहर|dopahar/.test(norm);
    const morning = /\bsubah\b|सुबह/.test(norm);
    return m[1] + ':00' + (evening ? ' PM' : morning ? ' AM' : '');
  }
  const titleCase = (s) => (/^[a-z]/i.test(s) ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : (NAME_HI[s] || s));

  function detectLanguage(text) {
    const t = String(text || '');
    const deva = /[ऀ-ॿ]/.test(t), latin = /[a-z]/i.test(t);
    if (deva && latin) return 'hinglish';
    if (deva) return 'hi';
    if (/\b(hai|hain|ka|ki|ko|bhej|bijli|dena|kal|nahi|beta|mujhe|karo|kara|hazaar|sau)\b/i.test(t)) return 'hinglish';
    return latin ? 'en' : 'unknown';
  }

  // ---------- main parser ----------
  const DISTRESS = /(tabiyat|tabeeyat|tabiat|tabeyat|तबियत|तबीयत)\s+(theek nahi|thik nahi|theek nahin|ठीक नहीं|kharab|खराब)|seene mein dard|सीने में दर्द|chakkar|चक्कर|gir gayi|gir gaya|गिर गई|गिर गया|saans nahi|सांस नहीं|bahut dard|बहुत दर्द/;

  function parse(text, opts) {
    opts = opts || {};
    const sttConf = typeof opts.sttConfidence === 'number' ? opts.sttConfidence : 0.9;
    const norm = normalize(text);
    const toks = norm ? norm.split(' ') : [];
    const out = { type: 'unknown', fields: {}, transcript: String(text || '').trim(), language: detectLanguage(text), flags: [], confidence: 0 };
    let factor = 0.3;
    const amount = parseAmount(text);
    const day = findDay(toks), rel = findRelative(toks);

    if (DISTRESS.test(norm)) {
      out.type = 'check_on_me';
      factor = 0.95;
    } else if (hasStem(toks, ['recharge', 'रिचार्ज'])) {
      out.type = 'mobile_recharge';
      if (amount) out.fields.amount = amount; else out.flags.push('amount_missing');
      factor = amount ? 0.92 : 0.8;
    } else if (hasStem(toks, ['bhej', 'भेज', 'transfer', 'ट्रांसफर']) && /(\S+)\s+(?:ko|को)\s/.test(norm)) {
      const m = norm.match(/(\S+)\s+(?:ko|को)\s/);
      const name = titleCase(m[1]);
      out.type = 'payment_to_person';
      out.fields.name = name;
      if (amount) out.fields.amount = amount; else out.flags.push('amount_missing');
      if (amount > RISK_LIMIT) out.flags.push('high_amount');
      factor = amount ? 0.9 : 0.55;
    } else if (hasStem(toks, ['bill', 'बिल'])) {
      out.type = 'bill_payment';
      const found = BILLERS.find(([, words]) => words.some((w) => toks.includes(w)));
      out.fields.biller = found ? found[0] : 'unknown';
      if (amount) out.fields.amount = amount; else out.flags.push('amount_missing');
      const due = day || rel;
      if (due) out.fields.due = due;
      factor = found ? 0.92 : 0.75;
    } else if (hasStem(toks, ['doctor', 'dr', 'daktar', 'dactar', 'डॉक्टर', 'डाक्टर', 'डॉ']) &&
               hasStem(toks, ['mil', 'मिल', 'appointment', 'अपॉइंटमेंट', 'dikha', 'दिखा', 'checkup', 'चेकअप', 'jana', 'jaana', 'जाना'])) {
      out.type = 'appointment';
      const di = toks.findIndex((t) => ['doctor', 'dr', 'daktar', 'dactar', 'डॉक्टर', 'डाक्टर', 'डॉ'].some((s) => t.startsWith(s)));
      const next = toks[di + 1];
      const docName = next && !NAME_STOP.has(next) ? titleCase(next) : '';
      out.fields.doctor = docName ? 'Dr. ' + docName : 'Doctor';
      if (day || rel) out.fields.day = day || rel;
      const time = findTime(norm);
      if (time) out.fields.time = time;
      factor = docName && (day || rel) ? 0.9 : docName ? 0.8 : 0.65;
    }

    out.confidence = Math.round(factor * (0.4 + 0.6 * sttConf) * 100) / 100;
    const d = describe(out);
    out.summaryEn = d.summaryEn;
    out.readbackHi = d.readbackHi;
    return out;
  }

  // ---------- what the product says ----------
  function whenHi(v) { return REL_HI[v] || DAY_HI[v] || ''; }
  function whenEn(v) { return v === 'day_after_tomorrow' ? 'the day after tomorrow' : v ? v : ''; }
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  function describe(it) {
    const f = it.fields || {};
    switch (it.type) {
      case 'bill_payment': {
        const bill = f.biller && f.biller !== 'unknown' ? cap(f.biller) + ' bill' : 'Bill';
        const due = f.due ? ', due ' + (REL_HI[f.due] ? whenEn(f.due) : 'on ' + cap(f.due)) : '';
        const amt = f.amount ? ' — ₹' + f.amount : ' — amount not stated, check the bill';
        const hi = (f.biller && BILLER_HI[f.biller] ? BILLER_HI[f.biller] + ' का ' : '') + 'बिल भरना है' +
          (f.due ? ', आखिरी तारीख ' + whenHi(f.due) : '') + (f.amount ? ', रुपये ' + hindiNumber(f.amount) : '');
        return { summaryEn: 'Pay ' + bill + due + amt, readbackHi: hi };
      }
      case 'mobile_recharge':
        return {
          summaryEn: 'Mobile recharge' + (f.amount ? ' ₹' + f.amount : ' — amount not stated'),
          readbackHi: 'मोबाइल रिचार्ज कराना है' + (f.amount ? ', रुपये ' + hindiNumber(f.amount) : ''),
        };
      case 'payment_to_person':
        return {
          summaryEn: 'Send ' + (f.amount ? '₹' + f.amount : 'money (amount unclear)') + ' to ' + f.name,
          readbackHi: f.name + ' को ' + (f.amount ? 'रुपये ' + hindiNumber(f.amount) + ' ' : '') + 'भेजने हैं',
        };
      case 'appointment':
        return {
          summaryEn: 'Meet ' + f.doctor + (f.day ? ' on ' + (REL_HI[f.day] ? whenEn(f.day) : cap(f.day)) : '') + (f.time ? ' at ' + f.time : ''),
          readbackHi: (f.day ? whenHi(f.day) + ' को ' : '') + (f.doctor || '').replace('Dr.', 'डॉक्टर') + ' से मिलना है',
        };
      case 'check_on_me':
        return { summaryEn: 'Kamla Devi says she is not feeling well — call her now', readbackHi: 'आपकी तबियत ठीक नहीं है' };
      case 'voice_message': {
        const why = { misheard: 'could not be understood automatically', noise: 'recorded in a noisy place', silence: 'was very short or silent', other_language: 'may be in another language' }[f.reason] || 'needs a listen';
        return { summaryEn: 'Voice message — ' + why + '. Please listen.', readbackHi: '' };
      }
      default:
        return { summaryEn: 'Could not understand — please listen to the audio', readbackHi: '' };
    }
  }

  // What Kamla hears when Rohan acts on a card.
  function announceHi(card) {
    if (card.status === 'called') return 'रोहन आपको फ़ोन करेंगे।';
    if (card.status !== 'done') return '';
    switch (card.type) {
      case 'bill_payment': return 'रोहन ने बिल भर दिया।';
      case 'mobile_recharge': return 'रोहन ने रिचार्ज कर दिया।';
      case 'payment_to_person': return 'रोहन ने पैसे भेज दिए।';
      case 'appointment': return 'रोहन ने ' + ((card.fields && card.fields.doctor) || 'डॉक्टर').replace('Dr.', 'डॉक्टर') + ' का समय बुक कर दिया।';
      default: return 'रोहन ने आपका संदेश देख लिया।';
    }
  }

  // ---------- yes / no by voice ----------
  const YES = ['haan', 'han', 'haa', 'ha', 'yes', 'ok', 'okay', 'sahi', 'hanji', 'हां', 'हाँ', 'जी', 'सही', 'ठीक', 'theek', 'thik'];
  const NO = ['nahi', 'nahin', 'na', 'no', 'galat', 'mat', 'नहीं', 'ना', 'गलत', 'मत'];
  function answer(text) {
    const norm = normalize(text);
    if (hasWord(norm, NO)) return 'no';
    if (hasWord(norm, YES)) return 'yes';
    return null;
  }

  return { RISK_LIMIT, THRESHOLDS, normalize, parseAmount, hindiNumber, detectLanguage, parse, describe, announceHi, answer };
});

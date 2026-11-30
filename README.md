# Haan Beta: elders speak, family says "haan"

A voice-first prototype for **Everyday access for all** (Scaler × Wispr Flow, *India Runs on Voice*, Round 2).

Kamla, 68, can't type on a phone but sends voice notes all day. She speaks a request ("Beta, bijli ka bill bhar dena…"). Haan Beta understands the Hindi/Hinglish, reads it back to her, and sends her son Rohan a clear **action card** with her original audio. Rohan approves with one tap. Kamla hears the result in Hindi. **Nothing happens without Rohan's tap, and no real payment or booking is made in this prototype.**

## Run it (one command, no keys)

```bash
docker compose up --build
```

Then open two tabs:

- Kamla (the elder): http://localhost:3000/kamla
- Rohan (her son): http://localhost:3000/rohan

No Docker? `node server.js` also works (Node 20+, no `npm install` needed, there are no dependencies).

The app starts and shows its main screen **without any secret key**. Cloud speech is optional and shows "key not set" when it is off.

## Try it

**With a microphone (Chrome or Edge):** press the big mic on Kamla's screen and speak Hindi or Hinglish, e.g. *"Mobile ka recharge kara do, paanch sau ka."* Say "haan" or "nahi", or tap the buttons.

**Without a microphone:** tap **Demo controls** on Kamla's screen. It has ready-made examples and a box to type what Kamla said. They run through the same pipeline as speech.

| Example | What happens |
|---|---|
| 1. Bijli bill | Bill card, amount missing so Rohan sees "check the bill", due tomorrow |
| 2. Dr. Sharma, Thursday | Appointment card |
| 3. Mobile recharge ₹500 | Recharge card |
| 4. ₹8,000 to Pappu | Approve is **locked** (new payee and over ₹5,000) until Rohan taps "I called her" |
| 5. "Tabiyat theek nahi" | No read-back. Urgent red card for Rohan. Kamla is told to press 112 if needed. No medical advice |
| 6. Noisy clip | "Too noisy" message, two retries, then her raw audio goes to Rohan as a voice message |

Also try the **Simulate no network** switch. The message is stored on the phone (IndexedDB) and sent automatically when the network returns.

## When things go wrong

| Situation | What Kamla hears / what happens |
|---|---|
| Noisy room (signal-to-noise under 10 dB) | "आसपास आवाज़ बहुत है…" then listens again |
| Silence or under 1 second of speech | "मुझे कुछ सुनाई नहीं दिया…" |
| Unclear audio (speech confidence under 0.6, or under 3 words) | "आवाज़ साफ़ नहीं आई…" |
| Not understood (intent confidence under 0.7) | Her audio goes to Rohan as a red voice-message card |
| Two failed retries | Same: audio goes to Rohan, nothing is guessed |
| Accents and dialects | Never rejected. Rohan sees the exact transcript **beside** her original audio |
| Hindi mixed with English | Normal input. English words are kept as heard. Kamla always hears Hindi, Rohan reads English |
| New payee or amount over ₹5,000 | Approve is locked until Rohan taps "I called her" |
| No network | Saved on the phone, sent when back online |

## How it works

- `public/intent.js`: understands Hindi, Hinglish and Devanagari requests with plain rules: bill, recharge, payment, appointment, health worry. It handles spoken amounts ("paanch sau", "dhai sau", "aath hazaar"), days, doctors and yes/no. The same file runs in the browser and in Node.
- `public/kamla.js`: the elder's screen: record, measure noise, listen, read back, confirm, send, queue offline.
- `public/rohan.js`: the inbox: action cards, Approve / Edit / Call her, the mock payment step.
- `server.js`: serves the screens, keeps cards in memory, pushes live updates to both tabs, enforces the risk rules on the server too. No dependencies.

Speech: the browser's built-in Hindi recognition and voice (free, no key). Optional: set `SARVAM_API_KEY` (and `SARVAM_MODEL` if the model name changes, see docs.sarvam.ai) for Sarvam speech-to-text when the browser has no speech recognition.

## Tests

```bash
node --test
```

23 tests cover the Hindi/Hinglish parsing, the six examples above, and the server's safety rules.

## Honest limits

- The understanding is rule-based on purpose (no key, no per-call cost, predictable). It covers five request types, not open-ended speech.
- Browser speech recognition accuracy depends on the browser and the speaker. It has not been tested on real elders' voices yet. That is the first thing to test.
- The Sarvam path is written but untested here, because it needs a key.
- Cards are kept in memory. Restarting the server clears them.
- Microphone access needs `localhost` or HTTPS.
- Hindi lines were written without a native-speaker review.
- Built by voice with Wispr Flow. Flow is a build tool here, not a runtime dependency.

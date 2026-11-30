# 3-minute demo video: shot list

Target length **2:45**, hard limit 3:00. Record the screen with your normal tool (OBS, Windows Game Bar, QuickTime). Use **Chrome**, allow the microphone, and put two windows side by side: **Kamla** (narrow, phone-width) on the left and **Rohan** (inbox) on the right. Start with `docker compose up --build` already running.

| Time | On screen | Say (in your own words) |
|---|---|---|
| 0:00 to 0:15 | Title or Kamla's screen | "Kamla is 68 and can't type on a phone. She sends voice notes all day. Her son Rohan lives in another city. Her note sits unread, and he calls back to ask the amount and the date. Haan Beta fixes that." |
| 0:15 to 0:50 | Press the mic and **speak** in Hindi/Hinglish: "Beta, bijli ka bill bhar dena, last date shayad kal hai." Read-back appears. Say or tap "haan". | "She just speaks. The product reads it back in Hindi so she can check it. She says haan." |
| 0:50 to 1:10 | Rohan's inbox: the card shows the summary, the exact words heard, and her audio. Tap Approve, then the mock payment step, then Mark done. Kamla's screen speaks. | "Rohan gets an action card with her own audio next to the transcript. One tap approves. Kamla hears that the bill is paid. Nothing runs without his tap." |
| 1:10 to 1:30 | Demo controls: example 3 (recharge). | "Hindi numbers work too: paanch sau becomes five hundred rupees." |
| 1:30 to 1:50 | Example 4 (₹8,000 to Pappu). Show Approve greyed out, then tap "I called her". | "For a new payee or anything over five thousand rupees, Approve stays locked until Rohan phones her." |
| 1:50 to 2:05 | Example 5 (health). Show the red urgent card. | "If she says she's unwell, there's no read-back. Rohan gets an urgent card straight away. No medical advice." |
| 2:05 to 2:30 | Example 6 (noise): noise message, retries, voice-message card. Then switch on "Simulate no network", send a request, switch it off: it delivers. | "In a noisy room it asks her to move, then sends her raw audio to Rohan instead of guessing. With no network, it keeps the message and sends it later." |
| 2:30 to 2:45 | Terminal or README | "It starts with one command and no keys, has automated tests, and we'll pilot with 200 elder and family pairs. Thank you." |

## Tips

- **Speak the first request for real** so the video shows voice working. Browser speech recognition can mishear. Do a couple of takes. If it keeps failing, use the typed box and say so in the narration.
- The Demo controls panel closes itself when you run an example, so it never covers the haan / nahi buttons.
- Press **Reset demo data** in Demo controls between takes.
- Optional: show 5 to 10 seconds of yourself dictating with Wispr Flow while building, if you have that footage.
- Upload to YouTube as **Public or Unlisted**. Open the link in a private window to check it plays, and that it is 3:00 or less.

# Submission checklist (deadline 30 Nov, 11:59 pm)

**1. GitHub**
- [ ] Repo is **public** (open the link in a private window).
- [ ] `docker-compose.yml` is in the repo root.
- [ ] On a clean clone: `docker compose up --build` starts and `http://localhost:3000/kamla` shows the main screen with **no keys set**.
- [ ] README explains how to run it.
- [ ] About 1,000 lines of your own code were written for this hackathon (server, intent logic, both screens), well over the 300-line minimum.

**2. YouTube demo**
- [ ] 3:00 or less, Public or Unlisted, shows the product working.

**3. Pitch deck PDF** (`docs/Haan-Beta-pitch-deck.pdf`)
- [ ] Covers: problem and solution, who it is for and how many, what it depends on, launch plan. All written as real text.
- [ ] Check the ~150 million (60+) and 10.5% figures against the UNFPA India Ageing Report 2023 before you submit.

**4. Live link (optional)**
- [ ] Only if you have time. Microphone access needs HTTPS, so host it somewhere that gives you a secure link. Not having one costs nothing.

**Then submit once.** You can only submit one time, so check every link first.

## Push to GitHub

```bash
cd haan-beta
git init
git add .
git commit -m "Haan Beta: voice-first requests from elders, approved by family"
git branch -M main
git remote add origin https://github.com/<your-username>/haan-beta.git
git push -u origin main
```

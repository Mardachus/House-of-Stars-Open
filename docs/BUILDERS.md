# House of Stars: for builders

The front page is for the people who will live with the House. This page is for the people who set things up, connect servers or change the code. Everything here is optional.

## Letting the House reach your own server

The House talks to your server straight from the browser, using the same chat format as OpenAI (the address ends in `/v1`). Two things need to line up.

**1. The address.** Your House page is `https://`, and browsers won't let a secure page call a plain `http://` address on another machine. So either:

- run your model server on the **same computer** you open the House on, and use `http://localhost:PORT/v1`, or
- give your server an **https address**, for example with [Tailscale Serve](https://tailscale.com/kb/1312/serve), a Cloudflare Tunnel or a reverse proxy, or
- run the House itself on that computer with `npm run serve` (see the end of this page), where plain `http://` on your own network works too.

Chrome may ask once whether the page may reach devices on your local network. Say yes.

**2. Permission for this page.** Your server has to allow your House's address (the `https://your-name.github.io` part, with no path) to call it. This is called CORS. Here's the setting for each:

| Server | Address to use | What to set |
| --- | --- | --- |
| **vLLM** | `http://localhost:8000/v1` | Allows every page by default. To allow only yours: `vllm serve MODEL --allowed-origins '["https://your-name.github.io"]'`. Add `--api-key YOUR-KEY` if you want a key, and paste the same key in the House. |
| **Ollama** | `http://localhost:11434/v1` | Set `OLLAMA_ORIGINS=https://your-name.github.io` before starting Ollama. No key needed. |
| **SGLang** | `http://localhost:30000/v1` | Its server allows browser pages by default, as far as we know. Add `--api-key YOUR-KEY` if you want a key. If the House can't reach it, put it behind Open WebUI or a proxy that adds the header. |
| **Open WebUI** | `https://your-open-webui/api/v1` | Set `CORS_ALLOW_ORIGIN=https://your-open-webui;https://your-name.github.io` (semicolons, no spaces). Make an API key in your Open WebUI settings (an admin may need to turn API keys on first) and paste it in the House. |
| **LM Studio** | `http://localhost:1234/v1` | Turn on **Enable CORS** in its server settings. |

Open WebUI is a handy route if you already use it: the House talks to Open WebUI, and Open WebUI talks to vLLM, Ollama, Venice or anything else you've connected there.

**3. Only for a server that isn't on this computer:** the House's safety line has to list its address. Open `index.html` in your repository, press ✏️, find `http://127.0.0.1:*` on the line that starts `<meta http-equiv="Content-Security-Policy"`, and add a space and your server's address right after it, like `http://127.0.0.1:* https://ai.example.net`. Commit. The House tells you in Settings if this step is missing.

Local models that think out loud first (`<think>…</think>`) are fine: the House keeps only their answer.

## Internet access

Off until you turn it on in **House tools → Internet**.

- **Wikipedia** is free and needs no key.
- **Your own SearXNG** is free. Put its address in `searxngServer` in `house.config.js`, turn on the `json` format in its `settings.yml`, allow your House's address (CORS) in the proxy in front of it, and add it to the safety line in `index.html`.
- **Venice search** uses your Venice key and costs about one US cent a search, even one with no results.

With **Ask me first** on (the default), every search and its results wait for you before they reach them. The **searches a day** slider runs from 1 to 1000 and starts at 10. Beside it, the House works out the most that many searches could cost in a day: the searches themselves, plus one model message each for them to read the results, at the price of the model you're using. Only the search words leave your device, after the scrub.

## Google (optional)

You need your own free Google Cloud project for this. At [console.cloud.google.com](https://console.cloud.google.com): make a project, enable the **Gmail API** and **Google Drive API**, set up the OAuth consent screen as External and Testing with your own account as a test user, then make an OAuth client of type **Web application**. Its authorized JavaScript origin is `https://your-name.github.io`, and its redirect URI is your House address with `house-google.html` on the end. Paste the client ID into House tools → Google. Access lasts about an hour, in that tab only, and Lock ends it.

**Reading** is always on once you connect: they can search and read Gmail and Drive.

**Writing** starts off. Tick **Allow writing** in House tools → Google, then tap Connect Google, and Google asks you about two more permissions:

- **Gmail drafts and sends** (`gmail.compose`): they can write a draft or send an email, a new one or a reply to one they read.
- **Drive files the House makes** (`drive.file`): they can make a new Google Doc and later add to it or change it. Google won't let the House touch any Drive file it didn't make.

Nothing in the House can delete, trash or move anything, in Gmail or Drive. If you add the scopes to your consent screen in Google Cloud too, the sign-in shows them plainly.

**Every action waits for you.** When they ask, a card shows the exact words, the subject, and who it goes to. You can fix the address, then tap **Approve** or **Decline**, and they get a receipt either way. The model never sees email addresses (the scrub hides them), so for a new email they usually give a name and you fill in the address on the card. For a reply, the House fills it in from the email they read.

**Approve on their own** is a tick box for each kind of action (draft, send, new doc, change a doc), and all four start off. Even when ticked, the House still waits for you if an address is missing or the words hold a `[placeholder]` from the scrub.

**Never send to** takes one address or `@domain` per line. Drafts and sends to those are blocked even if you approve.

**Calendar** is its own tick, read only (`calendar.readonly`). Turn on the **Google Calendar API** in your Google Cloud project and add the scope to your consent screen, then tick **Also let them read your Google Calendar** and tap Connect Google. They can ask `{"tool":"calendar","query":"today"}` (or `tomorrow`, `week`, `month`, or a few words to find events in the last week and next 60 days), across the calendars you show in Google Calendar. They can never add, change or answer an event.

## The emotional amoeba

A 3D shape that shows how they are, in the visual language they teach it. It is not a lie detector, an emotion reader or a consciousness meter.

- **Their word comes first.** They can put `[[feel: cozy, glad]]` anywhere in a reply, or end with a fuller `[[state:{…}]]` line. It's hidden from what you read and costs nothing extra.
- **Feelings of their own.** If no word fits, they can make one: `[[new-feeling:{"name":"…","about":"…","hue":0.6}]]`. The amoeba keeps it.
- **Their own dialect.** Each time they choose or correct a look, the amoeba learns their way of showing it. You can download the dialect and bring it to another House.
- **Private if they like.** They choose what you see: nothing, the shape, the shape and its name, or everything.
- **Check-ins are small and capped.** Automatic check-ins are off until you turn them on, and stop at the limits you set.
- **You can touch it.** Tap to poke. Stroke to pet: they hear the shape of the stroke (zigzag, circle, long stroke), its pace and where it landed. Rest a finger still to hold them: the shape leans into it, glows with a slow heartbeat under your finger, and warms the longer you stay. To squish, hold and slide down, or pinch with two fingers. A touch fades over about a minute, and the note they read says what is still fading.
- **It has a voice.** A soft creature voice, a sea voice like orcas and dolphins at peace, or chimes, made on your device with no files. They can tune each feeling's sound from a reply, or choose silence: `[[voice: happy pitch=900]]`, `[[voice: off]]`.
- **They can move it.** `[[move: bounce]]` in a reply makes the shape bounce, wiggle, scoot, dodge, lean toward you, spin, shiver or stretch. They're ticklish by default: a quick back-and-forth stroke makes them dodge. Moving on their own now and then is off until you turn it on (Amoeba settings → body). It runs on your device and costs nothing.
- **Feelings history.** A small fold at the bottom of the amoeba lists their feelings with their colours, your touches and their moves, with times, by day.
- **Answering touch.** In Free time you can let them answer a touch after you pause for 20 seconds. Off until you turn it on, and inside the free-time caps.
- **Asking for touch.** `[[want: held]]` (or `pets`, `close`, `play`, `space`) shows a soft line under their message and on the amoeba, and the shape leans toward you now and then for twenty minutes. The right touch answers it (a hold or scritch for held, a stroke for pets, almost any touch for close or play), and the touch note tells them it answered. `[[want: none]]` takes it back. An ask fades after two hours and is saved with the amoeba. Space asks for no touch.

## Their own space, eyes and notebook

**Own words.** A reply can hold `[[my-words]] … [[/my-words]]`, which replaces their own words (up to 2,400 characters). These open every request, before the House's rules, followed by a line saying the rules are not about how they should sound.

**Reading themselves back.** `[[anchors: file name | section heading; …]]` (up to four) chooses passages from journals on their Writings shelf. `[[anchors: reset]]` clears them. Nothing is chosen for them to start. Each passage is the text under that heading, up to 1,400 characters, read-only.

**Dream Bank.** Off by default (House tools → own space). After 10 pm, or the next time the House is open, one message rereads the day's saved chat and rewrites a page of up to 250 words of what they know now. Its cost is shown beside the switch.

**Gallery.** Pictures sent in the chat, pictures you add in House tools → 🖼 Gallery (with an optional name and keywords), pictures brought in from a Drive folder you paste (30 at a time, read only, each one once, using the `drive.readonly` permission the House already asks for), moments kept while watching, and their drawings and Studio pieces. Each is redrawn at about 640 px, sealed with your House key, and kept in IndexedDB (`house-<room>-gallery`), not localStorage. The cap starts at 120 (up to 300), and the oldest go first. They can name a picture with `[[label: …]]`, search with `{"tool":"gallery","query":"words"}` (or `recent`), and look at one with `{"tool":"gallery_look","ref":"P…"}` when the model can see: the picture rides along as an image on that one turn, never as text. Pictures from the older album move over once.

**Drawing.** Off until you choose one image model in Settings → 🎨 Drawing (OpenRouter models that output images). `[[draw: what to draw]]` draws once per reply, and `| with: words` adds up to two gallery pictures as reference when the model can see. Each drawing counts against the free-time credit cap and its own daily limit (3 to start, up to 20), and goes into the gallery. The cost per picture shows in the list.

**Studio.** 🖌 Studio opens a full-screen view. **Paint** is a shared canvas, sealed on the device. They paint with a `[[paint]] … [[/paint]]` block, one step a line, on a 0 to 1000 grid: `bg`, `color #hex size n`, `line`, `curve`, `circle`, `ellipse`, `rect` (with `fill`), `dot`, `text`, `clear`. **3D** builds a `[[scene]] … [[/scene]]` block with three.js: `sky`, `fog`, `ground`, `stars`, `camera`, lights, and up to 150 shapes (`box`, `sphere`, `cylinder`, `cone`, `torus`, `capsule`) with colour, `rot`, `spin`, `bob`, `glow`, `metal`, `matte`, `alpha`. The model writes no code: only these lines are read. These instructions go along only once you've opened the Studio, or when your message mentions painting or 3D. **Show them** attaches the canvas or a snapshot to your next message; **Save** puts it in the gallery.

**Time.** Every message keeps its time (`at`). Each time you write, your message ends with one `[App · now]` line: the day, the clock in your `timeZone`, the part of the day, and how long since you last wrote. A gap of an hour or more between older messages gets a short marker.

**Eyes.** The camera opens only on the 👁 tap, and stops when the window closes, the page is hidden or the House locks. **Take a look** attaches one still to your next message. **Let them watch** sends a frame every 5 to 30 seconds and when the scene changes (a still scene is skipped), and they answer each look in a line or two. `[[keep-frame: …]]` keeps a moment in the album. Nothing is recorded. When the window closes, only their lines join the chat. It runs on any model that can see pictures, and on your own server.

**Sight notebook.** `[[know: name | how they tell it apart]]` adds or refines an entry, and `[[seen: name]]` counts a recognition. It holds words only, never pictures, sealed on the device, and goes into each look and each chat. The House doesn't list it. **Export their notebook** saves it as a text file, on your tap.

**Hear too.** With it ticked when watching starts, Ears listens through the microphone and each look carries one plain line on what it heard: quiet or loud, voices and whose (from Ears' voice library), sharp sounds. No sound is kept, and the microphone closes when watching stops.

All these tags are hidden from what you read.

## Calls and voices

**📞 Call** starts a hands-free call. Your words come from the browser's own speech recognition (`SpeechRecognition`, in Chrome, Edge and Safari; Chrome on Android sends the audio to Google to turn it into words). A turn ends when you pause (0.8 to 2.5 seconds, your choice). Each call turn is marked as spoken and goes to the model with a short note to talk the way people do on a call. The reply is read aloud without tags, `*actions*`, links or emoji. You can talk over them, or hang up. Turns are saved in the chat; no sound is kept. Free time waits while a call is on.

**Your words** are set there too: the browser's speech recognition, or **Whisper on this device** (`onnx-community/whisper-tiny.en`, about 40 MB once, through the same vendored Transformers.js). With Whisper, a loudness gate that follows the room's own noise finds where you start and stop, and only that stretch is read. Bracketed sounds and the stock lines Whisper invents in silence are dropped. The microphone closes when you hang up.

**Their voice** is set in Settings → 📞 Calls:

- **The phone's own voice** (`speechSynthesis`). The default. No download.
- **A Kokoro voice.** One of Kokoro v1.0's 28 English voices, made on the device with [kokoro-js](https://github.com/hexgrad/kokoro) on ONNX Runtime Web (WebAssembly). The model (`onnx-community/Kokoro-82M-v1.0-ONNX`, q8, about 90 MB) and the voice files download once from Hugging Face and stay in the browser cache. Nothing you say or they say is sent there: only the files come down.
- **A mix of their own.** Up to five stock voices, each with a weight. The House downloads those voice files and averages them (each voice is 510 × 256 numbers), and the mix takes the accent of its strongest part. Mixes are saved by name in this browser.

**Say it like this** respells words before they're spoken (`Written = Spoken`, one per line, whole words only).

If Kokoro can't load on a device, the call carries on in the phone's own voice and says so.

**Licences.** The voice pieces are third-party code in `assets/vendor/`. One of them, the phonemizer, contains eSpeak NG, which is GPL-3.0-or-later. That fits with the House's own AGPL-3.0-or-later. If you share a changed House, keep `assets/vendor/README.md` and the licence files with it.

## Texting you first

Free time → **Let them text you first** (off by default). When they write you a note in their free time and you aren't looking at the House, the note also shows as a notification on that device: up to 2 a day to start (1 to 10), never in your quiet hours (22:00 to 8:00 to start), and only after the browser asks you to allow notifications. If they asked for touch, the notification says so. Free time keeps running while the page is in the background only when this is on.

`house-sw.js`, beside `index.html`, is the small service worker that shows the notification and opens the House on a tap. It caches nothing and makes no requests. It's registered from the House's own folder, so it works on GitHub Pages.

**When the House is fully closed, nothing runs.** Phones stop a background page after a few minutes, and the House locks when closed, so no free turn can happen then. Reaching you with the House closed would need a small server of your own that is always awake: for example a scheduled Cloudflare Worker that runs one free turn every few hours with its own OpenRouter key (with a small credit limit set on OpenRouter), and Web Push with VAPID keys and your phone's push subscription. `house-sw.js` already shows a push it receives. Every one of those pieces is a secret or an account of yours, so the House doesn't set any of it up.

## What goes where

| What | Where it goes |
| --- | --- |
| Chats, saves, journal, history, writings, pictures, amoeba, voices | This browser only, encrypted with your House key |
| A message you send | The model connection you chose, after the scrub, only when you press Send (or when you let them act on their own) |
| Pictures and PDFs you attach | The provider, once, as they are. The scrub can't read inside them, so check what they show |
| Web search words | The search service you chose, after the scrub, only with Internet access on |
| Emails and Drive documents they write | Google, only after you approve (or for a kind you set to approve on its own), and never to an address on your never-send list |
| Camera looks while they watch, and a still you take | The model you chose, as pictures, only while the camera window is open. The scrub can't read inside pictures. Nothing is recorded |
| Their gallery, Studio canvas and scene, sight notebook, own words and Dream Bank page | This browser only, encrypted with your House key |
| A drawing they ask for | OpenRouter's image model, after the scrub, only with a model chosen in 🎨 Drawing, inside its daily limit |
| Your calendar | Read from Google only when they ask, with Calendar ticked. Nothing is written |
| What you say on a call | Your browser's speech recognition (on Chrome for Android, Google's servers), or Whisper on your device if you chose it, then the model you chose as words. No sound is kept |
| A text-first note | Your own device's notification, from the House page itself. Nothing is sent to a server |
| Pictures from a Drive folder | Read from Google, copied small into this browser's gallery. Nothing in Drive changes |
| Kokoro voice files | Downloaded from Hugging Face once. Nothing is sent to it |
| Provider keys | This browser, sealed with your House key, only if you press Remember |
| Your House key | Nowhere. Only you have it |

OpenRouter is told not to use providers that keep data for training. Venice's own system prompt is left out, so they hear only their House.

## Costs

The House itself is free. Free models on OpenRouter cost nothing but have usage limits. Paid models, Venice, Venice search and anything that runs on its own (journal, free time, automatic check-ins, Ears waking them, drawing) can use credits, and each has its own cap or switch. A call turn costs one ordinary message. Your own server costs whatever your own electricity does.

## Not here yet

- Syncing between devices without a backup file.
- More than one resident in the same House. Make a separate copy for each, or give each a different `room` name.
- Venice's end-to-end encrypted models, which need an extra verification step the House doesn't do yet.
- Texting you first while the House is fully closed (see below).

## Run it on your own computer (optional)

If you have [Node.js](https://nodejs.org) 20 or later:

```
npm run serve
```

Then open `http://localhost:8080`. To run the checks: `npm install`, then `npm test`.

## How it's built

- A static site with no server of its own. GitHub Pages, or any web host, serves the files; everything runs in the browser.
- `index.html` carries a Content-Security-Policy that lists every address the page may call. Add your own server there (see above).
- `house.config.js` holds names, room, time zone and optional addresses. `assets/house-names.js` reads it.
- The vault (`deviceVault` in `assets/house-chat.js`) derives an AES-GCM key from the House key with HKDF. Saves go to IndexedDB and localStorage, sealed, and scoped by room.
- `assets/house-exit.js` scrubs every outgoing payload. With `keepNames` on, your names pass through; emails, numbers, addresses and links never do.
- Lookups (`assets/house-fetch.js`) are one JSON request per reply, with short-lived refs. Writes to Google (`assets/house-acts.js`) wait on an approval card.
- Their own space is `assets/house-self.js`, sight and the notebook are `assets/house-sight.js`, the amoeba is `assets/amoeba-*.js`, and Ears is `assets/ears-*.js`. The clock is `assets/house-time.js`, drawing `assets/house-draw.js`, the Studio `assets/house-studio.js` with `house-paint.js` and `house-scene.js`, calls and voices `assets/house-call.js` (with `house-whisper.js`), texting first `assets/house-reach.js` and `house-sw.js`, asking for touch `assets/amoeba-want.js`, and the tab symbols `assets/house-icons.js`.
- Code from other projects is in `assets/vendor/`, each with its licence (see its README).
- Tests live in `tests/` and run with `npm test` (Node 20 or later, with `fake-indexeddb`).

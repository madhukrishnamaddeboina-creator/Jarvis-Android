# B.U.M.B.L.E — Personal AI Assistant (Jarvis-style)

**B.U.M.B.L.E** = *Biometric Unified Mind & Behavioral Logic Engine*  
A Jarvis-inspired personal assistant named **Bumble**, built for your Android phone. It supports voice commands, spoken replies, a holographic HUD, and a brain that runs inside the phone. The Android app needs no API key.

This project combines the original Jarvis-Android starter with a new Bumble assistant experience into a complete, ready-to-use package: a mobile PWA (`www/`) + a full Android WebView app (`android/`) + a GitHub Actions workflow that builds an APK automatically.

---

## Download the app (Android)

**[⬇ Download Bumble.apk](https://github.com/madhukrishnamaddeboina-creator/Jarvis-Android/releases/latest/download/Bumble.apk)**

1. Open this page on your Android phone and tap the link above.
2. Open the downloaded file. If Android asks, allow installs from your browser.
3. Allow microphone access the first time you tap the mic.

This is a test (debug) build. To install a newer one you may need to uninstall the old app first, which erases its notes and settings.

## Setup

See [BUMBLE_SETUP.md](BUMBLE_SETUP.md) for setup, permissions and limits.

## What you get

- **Jarvis-style HUD**: holographic animated core, telemetry, command console.
- **Voice control**: tap the mic to speak; optional continuous wake-word mode ("Hey Bumble").
- **Spoken replies**: Bumble talks back using your device's TTS.
- **Personal assistant commands** (built-in, no API key needed):
  - Time / date / battery / system status
  - Open apps/sites (YouTube, Google, Gmail, GitHub, Maps, WhatsApp, Spotify)
  - Web search ("search for ...")
  - Notes ("take a note ...", "show my notes", "clear notes")
  - Reminders ("remind me to ... in 10 minutes") *(while app is open)*
  - Small talk / help
- **AI Brain (optional, you control the key)**:
  - **OpenAI (ChatGPT)**
  - **Google Gemini**
  - **OpenCode / any OpenAI-compatible endpoint** (set your own endpoint URL)
- **Secure by design**:
  - API keys are stored **only in your device's local storage** (not in code, not on a server).
  - No telemetry, no analytics, no backend.
  - External links open outside the app.
- **Hologram mode**: on-screen holographic projection. For a physical hologram effect, place a clear acrylic "pepper's ghost" pyramid on the phone screen while the HUD is active.

---

## Quickest way to use (no build needed)

1. Open the `www/index.html` file in **Chrome on Android** (or host the `www/` folder).
2. Tap the screen once (to allow audio), then tap the mic and speak.
3. Open **Settings (gear icon)** to set your name, wake word, and (optionally) your AI API key.

For the best voice experience on Android, use Chrome. Voice recognition depends on the device/browser Web Speech support.

### Host it locally (optional)
If you have Node installed: `npx serve www` then open the shown URL on your phone (same Wi-Fi).

---

## Build the Android APK

### Option A — GitHub Actions (no Android Studio needed)
1. Push this project to your GitHub repo.
2. Go to **Actions** -> **Build Bumble APK** -> **Run workflow**.
3. Download the **Bumble-debug-apk** artifact. It contains the installable `.apk`.

### Option B — Android Studio
1. Open the `android/` folder in Android Studio.
2. Let Gradle sync.
3. Build > Build APK(s).
4. Install the generated APK on your phone.

**Requirements (for local build):** JDK 17, Android SDK (API 34), Gradle 8.7+.

---

## Connect AI brains (Settings)

| Provider | What to enter |
|---|---|
| OpenAI (ChatGPT) | Provider: OpenAI, API key, model (e.g. `gpt-4o-mini`) |
| Google Gemini | Provider: Gemini, API key, model (e.g. `gemini-3.8-flash`) |
| OpenCode / compatible | Provider: OpenCode/compatible, API key, model, and your endpoint URL (e.g. `https://api.openai.com/v1/chat/completions` or your compatible endpoint) |

**Security tip:** use a restricted/limited API key. You can clear it anytime from Settings.

---

## Voice commands (examples)

- "Hey Bumble, what time is it?"
- "Hey Bumble, what's today's date?"
- "Hey Bumble, open YouTube"
- "Hey Bumble, search for Iron Man suit technology"
- "Hey Bumble, take a note buy groceries"
- "Hey Bumble, show my notes"
- "Hey Bumble, remind me to call mom in 10 minutes"
- "Hey Bumble, system status report"
- "Hey Bumble, tell me a joke"

When an AI brain is connected, you can ask anything and Bumble will answer like a personal assistant.

---

## Project structure

```
BumbleJarvis/
  www/                      # PWA (works in browser / installable)
    index.html
    styles.css
    app.js
    manifest.json
    sw.js
    icons/
  android/                  # Android Studio project (WebView wrapper)
    app/src/main/
      java/com/bumble/assistant/MainActivity.kt
      assets/www/           # bundled web app
      AndroidManifest.xml
  .github/workflows/build-apk.yml
  README.md
```

---

## Notes & limits (honest)

- This is a real, working personal assistant app, but it is not a sentient being and cannot literally control every function of your phone like movie-Jarvis. It can control what a web/app shell safely can (voice, AI, web actions, notes, reminders) and is designed to be extended.
- "Hologram" is an on-screen holographic visualization; a physical hologram requires a pepper's ghost pyramid accessory.
- Background wake-word listening 24/7 is limited by Android/browser power policies. Use the mic button or enable continuous listening while the app is open.
- Always review permissions and API keys you use.

## Security

- No server, no telemetry, no analytics.
- API keys stay in local storage on your device only.
- Microphone access is used only for voice commands.
- Use restricted API keys and rotate them if needed.

## License
Personal project. Use responsibly.

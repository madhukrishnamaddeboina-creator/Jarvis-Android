# Bumble setup on your phone

## 1. Install
If the old version is installed, uninstall it once (this erases its notes). Later builds install over the top.

Android or Play Protect may block the install because the app asks for accessibility and notification access
and was not installed from the Play Store. This is especially likely in India. If it is blocked, don't switch off
Play Protect; ask for a build without those two features.

## 2. AI keys
Settings (gear) > paste a **Gemini API key** and, for backup, an **OpenAI API key** > Save.
Use new keys. Do not put keys into this repository: it is public, and so are its APK downloads.
For your own local builds only, copy `android/.env.example` to `android/.env`.

## 3. Permissions (Settings > Permissions > Grant)
Grant only what you use.

| Permission | Where Android asks | Needed for |
|---|---|---|
| Microphone | Pop-up | Voice and wake word |
| Notifications | Pop-up | Reminders, missed calls, wake alerts |
| Display over other apps | Special access screen | HUD appearing on "Hey Bumble" |
| Full-screen notifications (Android 14+) | Special access screen | Waking the locked screen |
| Unrestricted battery | Pop-up | Keeping the wake word running |
| Contacts | Pop-up | "Message Ravi" |
| Phone | Pop-up | Calling, answer/decline, missed calls |
| SMS | Pop-up | Texts and away auto-reply |
| Caller ID and spam app | Pop-up | Away Mode: who is calling |
| Accessibility > "press Send in WhatsApp" | Accessibility settings | Sending WhatsApp without tapping Send |
| Notification access | Special access screen | Reading notifications |
| Do Not Disturb access | Special access screen | Toggling Do Not Disturb |

**Greyed-out switch?** Android restricts sideloaded apps. Open App info for Bumble > ⋮ > **Allow restricted settings**, then try again.

**Xiaomi, Oppo, Vivo, Realme:** in App info also allow Autostart, "Show on lock screen" and "Open windows while running in background".

## 4. Try it
- Turn on **"Hey Bumble" wake word** in Settings and keep the notification.
- "Hey Bumble" ... "send a message to Ravi on WhatsApp that I'll be late" ... "yes".
- "Set a timer for 5 minutes", "turn on the flashlight", "open YouTube", "read my notifications".
- Turn on **Away Mode**. Missed or declined calls get a text, and a Briefing card lists them.
- While a call rings: "Hey Bumble" ... "answer" or "decline and tell them I'll call back".

## Limits
- After a restart, open Bumble once: Android does not allow the microphone to start by itself.
- The wake word works offline; the words you say afterwards go to your phone's speech service and the AI provider.
- Continuous listening uses noticeably more battery. A ringtone or music can stop it hearing you.
- Android does not let apps talk to the caller on a normal call, or switch Wi-Fi directly.
- Away auto-replies are SMS (your carrier may charge), at most one per number every 6 hours.
- Unlocking is required before messages, calls, notifications or apps.

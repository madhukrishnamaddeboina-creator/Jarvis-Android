# Daily auto-posting: connect your accounts

The app posts by itself every day at about 2:40 PM India time, writing a new ad from your work. It is free.

For each platform you create a free "app" once, copy its two codes into **Admin > Channels > Connect an account**,
press **Connect**, then **Approve in browser**. The IDs and tokens are collected for you.

Enter codes only in the app. Never send them in a chat or put them on GitHub.

The connect screen shows your **Redirect URL**:
`https://qhahybnqmsjedusgixzm.supabase.co/functions/v1/publish-social`

## Instagram + Facebook Page (one connection for both)
Instagram must be a Business or Creator account linked to your Facebook Page.
1. developers.facebook.com > My Apps > Create App (manage Page / Instagram).
2. App settings > Basic: Privacy Policy URL
   `https://github.com/madhukrishnamaddeboina-creator/Jarvis-Android/blob/marketing-apk/PRIVACY.md`.
   Copy the **App ID** and **App Secret**.
3. Facebook Login > Settings > Valid OAuth Redirect URIs: paste the Redirect URL.
4. Switch the app to **Live** (in Development mode others cannot see the posts).
5. In Marketing Hub: Connect, approve, tick your Page and Instagram account.

## YouTube
1. console.cloud.google.com > new project > enable **YouTube Data API v3**.
2. Google Auth Platform: **External**, then **Publish app** (in "Testing" the sign-in ends after 7 days).
3. Clients > Create client > **Web application**, add the Redirect URL. Copy Client ID and Client Secret.
4. In Marketing Hub: Connect. On "Google hasn't verified this app" choose Advanced > continue (it is your app).

## Pinterest
1. developers.pinterest.com > create an app (needs a Pinterest business account). Wait for Trial access.
2. Add the Redirect URL in the app settings. Copy App ID and App secret.
3. Make sure you have at least one board, then Connect in Marketing Hub.
4. Request **Standard access** (Pinterest asks for a short screen recording of you connecting and posting).
   Until it is approved, Pinterest does not let pins be public, so posts will fail or stay hidden.

## AI-written ads (optional, free with daily limits)
Get a key at aistudio.google.com, then add it in Supabase > MarKet auto > Edge Functions > Secrets as
`GEMINI_API_KEY`.

## Check, use, stop
Add works under **Items** (JPEG pictures for Instagram; MP4/MOV up to 50 MB). **Dry run** previews, **Run now**
posts, **Logs** shows errors. Untick **Enabled** on a channel to stop it.

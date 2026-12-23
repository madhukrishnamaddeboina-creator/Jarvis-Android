# Daily auto-posting: connect your accounts

Once connected, the app posts by itself every day at about 2:40 PM India time. It picks the work that has waited
longest, writes an ad in that day's style (7 styles in rotation) and posts it. All of this is free.

Enter keys only in the app (Channels) or in Supabase. Never send them in a chat or put them on GitHub.

## 0. First
1. Update the Marketing Hub app from the download link.
2. Add your works under **Items**: paintings, sketches, short films and so on, each with a picture or video.
   Pictures for Instagram must be JPEG. Videos: MP4 or MOV, at most 50 MB.
   Add several: with only one or two, the same work comes back every other day.

## 1. Instagram and Facebook Page
Your Instagram must be a **Business or Creator** account linked to your Facebook Page.
1. Go to developers.facebook.com > My Apps > Create App. Choose the option for managing your Page / Instagram.
2. App settings > Basic: set Privacy Policy URL to
   `https://github.com/madhukrishnamaddeboina-creator/Jarvis-Android/blob/marketing-apk/PRIVACY.md`
3. Switch the app to **Live**. In Development mode, others cannot see what it posts.
4. Open Tools > Graph API Explorer, pick your app, and add the permissions `pages_show_list`,
   `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
   Press **Generate Access Token** and approve.
5. Open Tools > Access Token Debugger, paste that token, press **Debug**, then **Extend Access Token**. Copy the new one.
6. Back in Graph API Explorer, paste the new token and run
   `me/accounts?fields=name,id,access_token,instagram_business_account`
   - `id` is your **Facebook Page ID**
   - `access_token` is your **Page Access Token**
   - `instagram_business_account.id` is your **Instagram Business ID**
7. In the app > Channels:
   - **facebook**: Page ID and Page Access Token, tick Enabled, Save.
   - **instagram**: Instagram Business ID and the same Page Access Token, tick Enabled, Save.

## 2. YouTube (videos only, each video once)
1. console.cloud.google.com > new project > APIs & Services > Library > enable **YouTube Data API v3**.
2. Google Auth Platform: user type **External**, then **Publish app** (status "In production").
   If left in "Testing", the sign-in stops working after 7 days.
3. Clients > Create client > **Web application**. Add the redirect URI
   `https://developers.google.com/oauthplayground`. Copy the Client ID and Client Secret.
4. Open developers.google.com/oauthplayground > gear icon > **Use your own OAuth credentials**, paste both.
5. In step 1 enter the scope `https://www.googleapis.com/auth/youtube.upload`, press Authorize, choose your channel.
   On the "Google hasn't verified this app" screen choose Advanced > continue (it is your own app).
6. Press **Exchange authorization code for tokens** and copy the **Refresh token**.
7. In the app > Channels > **youtube**: Client ID, Client Secret, Refresh Token, tick Enabled, Save.

## 3. AI-written ads (optional, free)
Without this, ads use built-in wording. For AI wording:
1. Get a key at aistudio.google.com > Get API key (free tier, with daily limits).
2. Supabase > project **MarKet auto** > Edge Functions > Secrets > add `GEMINI_API_KEY`.

## Check it
In the app > Admin press **Dry run**. It shows the ad it would post and posts nothing.
**Run now** posts for real. Errors appear under **Logs**.

## Stop it
Untick **Enabled** on a channel, or add the Supabase secret `KILL_SWITCH` = `true` to stop everything.

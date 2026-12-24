// Posts photos and videos to Instagram, a Facebook Page and YouTube through their official free APIs.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

interface Item {
  id: string; user_id: string; type: string; title: string; slug: string; description: string;
  price: number | null; currency: string; external_url: string; cover_url: string | null;
  video_url: string | null; tags: string[];
}
type Config = Record<string, string>;
type Channel = "instagram" | "facebook" | "youtube" | "pinterest";

const CHANNELS: Channel[] = ["instagram", "facebook", "youtube", "pinterest"];
const GRAPH = "https://graph.facebook.com";

// Removes keys and tokens from an error message before it is stored or shown.
function scrub(message: string, cfg: Record<string, unknown>) {
  let out = message.replace(/bot\d+:[\w-]+/g, "bot***").replace(/(api\/webhooks\/)[\w/-]+/g, "$1***");
  for (const [key, value] of Object.entries(cfg)) {
    if (/token|secret|password|webhook/i.test(key) && typeof value === "string" && value.length >= 8) out = out.split(value).join("***");
  }
  return out.slice(0, 500);
}

// A different kind of ad each day.
const STYLES = [
  { name: "announcement", hook: "Just shared:", ask: "Take a look and tell me what you think.", brief: "a short, proud announcement" },
  { name: "story", hook: "The story behind this one:", ask: "Which part speaks to you?", brief: "a tiny story about the work" },
  { name: "question", hook: "What do you see first?", ask: "Answer in the comments.", brief: "opens with a question to the viewer" },
  { name: "collector", hook: "One for your collection:", ask: "Message me if you would like it.", brief: "speaks to someone who might buy or keep it" },
  { name: "spotlight", hook: "Today's spotlight:", ask: "Share it with someone who would enjoy it.", brief: "puts one striking detail in the spotlight" },
  { name: "invitation", hook: "Come and see:", ask: "Follow for more of my work.", brief: "a warm invitation to see more" },
  { name: "personal", hook: "Made by me, shared with you:", ask: "Your feedback helps me create the next one.", brief: "personal, first person, from the artist" },
];
type Style = (typeof STYLES)[number];
const todaysStyle = (offset: number) => STYLES[(Math.floor(Date.now() / 86400000) + offset) % STYLES.length];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Uses Google's Gemini when a GEMINI_API_KEY secret is set; otherwise (or on any error) a built-in template.
async function aiText(item: Item, style: Style, channel: string): Promise<string | null> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash";
  const prompt = `Write the text of a ${channel} post promoting my own work. Style: ${style.brief}.
Use only the facts below. Do not invent awards, discounts, deadlines, reviews or numbers.
Under 80 words, plain text, no hashtags, no links, no price.
Type: ${item.type.replace("_", " ")}
Title: ${item.title}
Description: ${item.description || "(none)"}`;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("").trim() || null;
  } catch {
    return null;
  }
}

async function writeAd(item: Item, channel: string, style: Style) {
  const tags = [item.type.replace("_", ""), ...(item.tags || []), "art"]
    .map((t) => "#" + t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""))
    .filter((t) => t.length > 1);
  const text = (await aiText(item, style, channel)) ||
    `${style.hook} ${item.title}\n\n${(item.description || "").trim()}\n\n${style.ask}`;
  const price = item.price != null ? `\n\nPrice: ${item.currency} ${item.price}` : "";
  const isMedia = item.external_url === item.video_url || item.external_url === item.cover_url;
  const link = isMedia ? "" : `\n\n${item.external_url}`;
  return `${text}${price}${link}\n\n${[...new Set(tags)].slice(0, 8).join(" ")}`.replace(/\n{3,}/g, "\n\n").slice(0, 2200);
}

// Calls the Meta Graph API. The token is sent in a header so it never ends up in logs.
async function graph(version: string, path: string, token: string, params?: Record<string, string>) {
  const res = await fetch(`${GRAPH}/${version}/${path}`, {
    method: params ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}` },
    body: params ? new URLSearchParams(params) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error?.message || `Meta API error ${res.status}`);
  return data;
}

async function postInstagram(cfg: Config, item: Item, ad: string) {
  const { ig_user_id: id, access_token: token } = cfg;
  if (!id || !token) throw new Error("Instagram needs the account ID and access token");
  const v = cfg.api_version || "v23.0";
  const media: Record<string, string> = item.video_url
    ? { media_type: "REELS", video_url: item.video_url, share_to_feed: "true" }
    : { image_url: item.cover_url! };
  if (!item.video_url && !/\.jpe?g($|\?)/i.test(item.cover_url!)) throw new Error("Instagram accepts JPEG pictures only");
  const box = await graph(v, `${id}/media`, token, { ...media, caption: ad });
  // Instagram processes the file before it can be published.
  for (let i = 0; ; i++) {
    const { status_code } = await graph(v, `${box.id}?fields=status_code`, token);
    if (status_code === "FINISHED") break;
    if (status_code === "ERROR" || status_code === "EXPIRED") throw new Error("Instagram rejected the file. Check its size, length and format.");
    if (i >= 18) throw new Error("Instagram was still processing the video. It will be tried again on a later day.");
    await sleep(5000);
  }
  return await graph(v, `${id}/media_publish`, token, { creation_id: box.id });
}

async function postFacebook(cfg: Config, item: Item, ad: string) {
  const { page_id: id, access_token: token } = cfg;
  if (!id || !token) throw new Error("Facebook needs the Page ID and Page access token");
  const v = cfg.api_version || "v23.0";
  return item.video_url
    ? await graph(v, `${id}/videos`, token, { file_url: item.video_url, title: item.title, description: ad })
    : await graph(v, `${id}/photos`, token, { url: item.cover_url!, caption: ad });
}

async function postYouTube(cfg: Config, item: Item, ad: string) {
  const { client_id, client_secret, refresh_token } = cfg;
  if (!client_id || !client_secret || !refresh_token) throw new Error("YouTube needs client ID, client secret and refresh token");
  const auth = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: "refresh_token" }),
  }).then((r) => r.json());
  if (!auth.access_token) throw new Error(`YouTube sign-in failed: ${auth.error_description || auth.error || "no token"}`);

  const video = await fetch(item.video_url!);
  const size = video.headers.get("content-length");
  if (!video.ok || !size) throw new Error("Could not read the video file");
  const type = video.headers.get("content-type") || "video/mp4";
  const start = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${auth.access_token}`, "Content-Type": "application/json",
      "X-Upload-Content-Length": size, "X-Upload-Content-Type": type,
    },
    body: JSON.stringify({
      snippet: { title: item.title.replace(/[<>]/g, "").slice(0, 100), description: ad.replace(/[<>]/g, ""), tags: item.tags, categoryId: "1" },
      status: { privacyStatus: cfg.privacy || "public", selfDeclaredMadeForKids: false },
    }),
  });
  const uploadUrl = start.headers.get("location");
  if (!uploadUrl) throw new Error(`YouTube refused the upload: ${(await start.text()).slice(0, 300)}`);
  const res = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": type, "Content-Length": size }, body: video.body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) throw new Error(`YouTube upload failed: ${data.error?.message || res.status}`);
  return { id: data.id };
}

async function pinterestToken(cfg: Config) {
  const res = await fetch("https://api.pinterest.com/v5/oauth/token", {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${cfg.client_id}:${cfg.client_secret}`)}` },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cfg.refresh_token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) throw new Error(`Pinterest sign-in failed: ${data.message || res.status}. Press Connect again.`);
  return data.access_token as string;
}

async function postPinterest(cfg: Config, item: Item, ad: string) {
  if (!cfg.client_id || !cfg.client_secret || !cfg.refresh_token || !cfg.board_id) throw new Error("Pinterest is not connected yet. Press Connect.");
  const token = await pinterestToken(cfg);
  const isMedia = item.external_url === item.video_url;
  const res = await fetch("https://api.pinterest.com/v5/pins", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      board_id: cfg.board_id, title: item.title.slice(0, 100), description: ad.slice(0, 800),
      link: isMedia ? undefined : item.external_url,
      media_source: { source_type: "image_url", url: item.cover_url },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Pinterest: ${data.message || res.status}`);
  return { id: data.id };
}

const POSTERS = { instagram: postInstagram, facebook: postFacebook, youtube: postYouTube, pinterest: postPinterest };

// ---------- one-tap connection: the owner approves once and the keys are collected here ----------
type Platform = "meta" | "youtube" | "pinterest";
const STORED_AS: Record<Platform, string> = { meta: "facebook", youtube: "youtube", pinterest: "pinterest" };
const callbackUrl = () => `${Deno.env.get("SUPABASE_URL")}/functions/v1/publish-social`;

function approvalUrl(platform: Platform, clientId: string, state: string) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: callbackUrl(), response_type: "code", state });
  if (platform === "youtube") {
    q.set("scope", "https://www.googleapis.com/auth/youtube.upload");
    q.set("access_type", "offline");
    q.set("prompt", "consent");
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }
  if (platform === "pinterest") {
    q.set("scope", "boards:read,pins:read,pins:write,user_accounts:read");
    return `https://www.pinterest.com/oauth/?${q}`;
  }
  q.set("scope", "pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,business_management");
  return `https://www.facebook.com/v23.0/dialog/oauth?${q}`;
}

// deno-lint-ignore no-explicit-any
type Db = any;

async function saveChannel(db: Db, userId: string, channel: string, enabled: boolean, config: Config) {
  const { data: row } = await db.from("channel_configs").select("id").eq("user_id", userId).eq("channel", channel).maybeSingle();
  const values = { user_id: userId, channel, enabled, config_json: config };
  const { error } = row
    ? await db.from("channel_configs").update(values).eq("id", row.id)
    : await db.from("channel_configs").insert({ ...values, daily_limit: 1 });
  if (error) throw new Error(error.message);
}

async function finishConnect(db: Db, platform: Platform, userId: string, cfg: Config, code: string) {
  const app = { client_id: cfg.client_id, client_secret: cfg.client_secret };
  const exchange = { code, redirect_uri: callbackUrl(), grant_type: "authorization_code" };
  if (platform === "youtube") {
    const t = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ ...app, ...exchange }) }).then((r) => r.json());
    if (!t.refresh_token) throw new Error(t.error_description || t.error || "Google sent no refresh token");
    await saveChannel(db, userId, "youtube", true, { ...app, refresh_token: t.refresh_token, privacy: "public" });
    return "YouTube is connected.";
  }
  if (platform === "pinterest") {
    const headers = { Authorization: `Basic ${btoa(`${app.client_id}:${app.client_secret}`)}` };
    const t = await fetch("https://api.pinterest.com/v5/oauth/token", { method: "POST", headers, body: new URLSearchParams(exchange) }).then((r) => r.json());
    if (!t.refresh_token) throw new Error(t.message || "Pinterest sent no refresh token");
    const boards = await fetch("https://api.pinterest.com/v5/boards?page_size=25", { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => r.json());
    const board = boards.items?.[0];
    if (!board) throw new Error("Create a board on Pinterest first, then press Connect again.");
    await saveChannel(db, userId, "pinterest", true, { ...app, refresh_token: t.refresh_token, board_id: board.id });
    return `Pinterest is connected. Pins go to the board "${board.name}".`;
  }
  const token = async (params: Record<string, string>) => {
    const res = await fetch(`${GRAPH}/v23.0/oauth/access_token?${new URLSearchParams({ ...app, ...params })}`);
    const data = await res.json().catch(() => ({}));
    if (!data.access_token) throw new Error(data.error?.message || "Facebook sent no token");
    return data.access_token as string;
  };
  const short = await token({ code, redirect_uri: callbackUrl() });
  const long = await token({ grant_type: "fb_exchange_token", fb_exchange_token: short });
  const { data: pages = [] } = await graph("v23.0", "me/accounts?fields=name,id,access_token,instagram_business_account", long);
  // deno-lint-ignore no-explicit-any
  const page = pages.find((p: any) => p.instagram_business_account) || pages[0];
  if (!page) throw new Error("No Facebook Page was shared. Press Connect again and tick your Page.");
  await saveChannel(db, userId, "facebook", true, { ...app, page_id: page.id, access_token: page.access_token });
  const ig = page.instagram_business_account?.id;
  if (!ig) return `Facebook Page "${page.name}" is connected. No Instagram business account is linked to it yet.`;
  await saveChannel(db, userId, "instagram", true, { ig_user_id: ig, access_token: page.access_token });
  return `Facebook Page "${page.name}" and Instagram are connected.`;
}

// The page the platform sends the owner back to. The one-time random "state" proves who started it.
async function handleCallback(db: Db, req: Request) {
  const q = new URL(req.url).searchParams;
  const state = q.get("state") || "";
  const reply = (text: string, status = 200) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  if (!state) return reply("Method not allowed", 405);
  const { data: rows } = await db.from("channel_configs").select("*").eq("config_json->>oauth_state", state);
  const row = rows?.[0];
  if (!row || Number(row.config_json.oauth_expires) < Date.now()) return reply("This link has expired. Go back to the app and press Connect again.", 400);
  const cfg = row.config_json as Config;
  const { oauth_state: _used, oauth_expires: _e, ...kept } = cfg;
  await db.from("channel_configs").update({ config_json: kept }).eq("id", row.id);
  const code = q.get("code");
  if (!code) return reply("Not connected: you did not approve access. You can press Connect again.", 400);
  try {
    const done = await finishConnect(db, cfg.oauth_platform as Platform, row.user_id, cfg, code);
    return reply(`${done}\n\nYou can close this page and go back to the Marketing Hub app.`);
  } catch (err) {
    return reply(`Not connected: ${err instanceof Error ? err.message : String(err)}`, 400);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") {
    return await handleCallback(createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), req);
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if ((Deno.env.get("KILL_SWITCH") || "").toLowerCase() === "true") return json({ ok: false, error: "KILL_SWITCH is enabled" }, 503);

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey);

  // Callers: the daily schedule (cron secret) or a signed-in admin.
  const secret = Deno.env.get("CRON_SECRET") || "";
  let ownerId: string | null = null;
  if (!secret || req.headers.get("x-cron-secret") !== secret) {
    const header = req.headers.get("Authorization") || "";
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: header } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    const { data: row } = await admin.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (!row) return json({ error: "Forbidden: admin access required" }, 403);
    ownerId = user.id;
  }
  const { dryRun = false, action, platform, clientId, clientSecret } = await req.json().catch(() => ({}));

  if (action === "connect") {
    if (!ownerId) return json({ error: "Sign in to connect an account" }, 401);
    if (!Object.hasOwn(STORED_AS, platform) || !clientId?.trim() || !clientSecret?.trim()) return json({ ok: false, error: "Enter both codes first" });
    const channel = STORED_AS[platform as Platform];
    const { data: row } = await admin.from("channel_configs").select("*").eq("user_id", ownerId).eq("channel", channel).maybeSingle();
    const state = crypto.randomUUID();
    try {
      await saveChannel(admin, ownerId, channel, row?.enabled ?? false, {
        ...(row?.config_json || {}), client_id: clientId.trim(), client_secret: clientSecret.trim(),
        oauth_state: state, oauth_expires: String(Date.now() + 15 * 60000), oauth_platform: platform,
      });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message });
    }
    return json({ ok: true, url: approvalUrl(platform as Platform, clientId.trim(), state) });
  }

  const { data: locked } = await admin.rpc("try_marketing_run_lock");
  if (locked === false) return json({ ok: false, error: "Another marketing run is already in progress" }, 409);
  try {
    let query = admin.from("channel_configs").select("*").eq("enabled", true).in("channel", CHANNELS);
    if (ownerId) query = query.eq("user_id", ownerId);
    const { data: configs, error } = await query;
    if (error) return json({ ok: false, error: error.message }, 500);

    const results = await Promise.all((configs || []).map(async (cfg) => {
      const channel = cfg.channel as Channel;
      const startOfDay = new Date(Date.now()).setUTCHours(0, 0, 0, 0);
      const { data: tried } = await admin.from("marketing_logs").select("item_id,created_at,status")
        .eq("channel", channel).in("status", ["sent", "failed"]).order("created_at", { ascending: false }).limit(1000);
      const sent = (tried || []).filter((l) => l.status === "sent");
      const today = sent.filter((l) => Date.parse(l.created_at) >= startOfDay).length;
      if (!dryRun && today >= Math.max(1, cfg.daily_limit || 1)) return { channel, status: "skipped", reason: "daily_limit_reached" };

      // When each work was last tried here. Failures count too, so one broken file cannot block the queue.
      const last = new Map<string, number>();
      for (const l of tried || []) if (!last.has(l.item_id)) last.set(l.item_id, Date.parse(l.created_at));
      const posted = new Set(sent.map((l) => l.item_id));
      const { data: items } = await admin.from("items").select("*").eq("user_id", cfg.user_id).eq("status", "active")
        .order("created_at", { ascending: false }).limit(500);
      const usable = ((items || []) as Item[]).filter((i) => (channel === "youtube" ? i.video_url : i.video_url || i.cover_url));
      // New work first, then the one that has waited longest, so there is a post every day.
      // YouTube is the exception: each video is uploaded only once.
      const item = usable
        .filter((i) => channel !== "youtube" || !posted.has(i.id))
        .sort((a, b) => (last.get(a.id) || 0) - (last.get(b.id) || 0))[0];
      if (!item) {
        const reason = !usable.length
          ? (channel === "youtube" ? "no_item_with_video" : "no_item_with_picture_or_video")
          : "every_video_already_uploaded";
        return { channel, status: "skipped", reason };
      }
      const style = todaysStyle(CHANNELS.indexOf(channel));
      const ad = await writeAd(item, channel, style);
      if (dryRun) return { channel, status: "draft", title: item.title, style: style.name, copy: ad };

      let status = "sent";
      let meta: Record<string, unknown>;
      try {
        meta = { response: await POSTERS[channel]((cfg.config_json || {}) as Config, item, ad) };
      } catch (err) {
        status = "failed";
        meta = { error: scrub(err instanceof Error ? err.message : String(err), (cfg.config_json || {}) as Config) };
      }
      await admin.from("marketing_logs").insert({ item_id: item.id, channel, status, generated_copy: ad, response_meta: { ...meta, style: style.name } });
      return { channel, status, title: item.title, error: meta.error };
    }));
    return json({ ok: true, dryRun, results });
  } finally {
    await admin.rpc("release_marketing_run_lock");
  }
});

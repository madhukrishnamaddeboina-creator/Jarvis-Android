import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

type ItemType = "book" | "product" | "website" | "painting" | "sketch" | "short_film";
type Channel = "telegram" | "discord" | "bluesky" | "mastodon" | "webhook" | "instagram";

interface Item {
  id: string;
  user_id: string;
  type: ItemType;
  title: string;
  slug: string;
  description: string;
  price: number | null;
  currency: string;
  external_url: string;
  cover_url: string | null;
  tags: string[];
  status: "active" | "paused";
  last_promoted_at: string | null;
}

interface ChannelConfig {
  channel: Channel;
  enabled: boolean;
  config_json: Record<string, unknown>;
  daily_limit: number;
}

const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN") || "*";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Removes keys and tokens from an error message before it is stored or shown.
function scrub(message: string, cfg: Record<string, unknown>) {
  let out = message.replace(/bot\d+:[\w-]+/g, "bot***").replace(/(api\/webhooks\/)[\w/-]+/g, "$1***");
  for (const [key, value] of Object.entries(cfg)) {
    if (/token|secret|password|webhook/i.test(key) && typeof value === "string" && value.length >= 8) out = out.split(value).join("***");
  }
  return out.slice(0, 500);
}

function isSafeHttpUrl(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function withUtm(url: string, channel: string, slug: string) {
  if (!isSafeHttpUrl(url)) return url;
  try {
    const u = new URL(url);
    if (!u.searchParams.has("utm_source")) u.searchParams.set("utm_source", channel);
    if (!u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", "auto_daily");
    if (!u.searchParams.has("utm_campaign")) u.searchParams.set("utm_campaign", slug || "promo");
    return u.toString();
  } catch {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}utm_source=${encodeURIComponent(channel)}&utm_medium=auto_daily&utm_campaign=${encodeURIComponent(slug || "promo")}`;
  }
}

function pickHook(item: Item) {
  const hooks: Record<ItemType, string[]> = {
    book: [`New read worth your time: ${item.title}`, `If you love a good story, meet ${item.title}`, `Book spotlight: ${item.title}`],
    product: [`Discover something useful: ${item.title}`, `Worth a look: ${item.title}`, `Product spotlight: ${item.title}`],
    painting: [`New painting: ${item.title}`, `From my easel: ${item.title}`],
    sketch: [`New sketch: ${item.title}`, `From my sketchbook: ${item.title}`],
    short_film: [`Watch my short film: ${item.title}`, `Now showing: ${item.title}`],
    website: [`Check this out: ${item.title}`, `A link worth bookmarking: ${item.title}`, `Worth exploring: ${item.title}`],
  };
  const list = hooks[item.type];
  return list[Math.floor(Math.random() * list.length)];
}

function benefitLine(item: Item) {
  const desc = (item.description || "").trim();
  if (desc) return desc.length > 180 ? desc.slice(0, 177).trimEnd() + "..." : desc;
  if (item.type === "book") return "A fresh read you can dive into today.";
  if (item.type === "product") return "A practical pick designed to make life easier.";
  if (item.type === "painting") return "An original painting.";
  if (item.type === "sketch") return "An original sketch.";
  if (item.type === "short_film") return "A short film worth a few minutes of your day.";
  return "A useful destination with something valuable to offer.";
}

function hashtags(item: Item) {
  const base: Record<ItemType, string[]> = {
    book: ["#books", "#reading", "#bookrecommendation"],
    product: ["#products", "#newfind", "#shop"],
    painting: ["#painting", "#art", "#artist"],
    sketch: ["#sketch", "#drawing", "#art"],
    short_film: ["#shortfilm", "#film", "#filmmaking"],
    website: ["#website", "#discover", "#online"],
  };
  const tagTags = (item.tags || [])
    .slice(0, 3)
    .map((t) => "#" + t.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24))
    .filter((t) => t.length > 1);
  return [...new Set([...base[item.type], ...tagTags])].slice(0, 5).join(" ");
}

function templateCopy(item: Item, channel: string, targetUrl: string) {
  const hook = pickHook(item);
  const benefit = benefitLine(item);
  const tags = hashtags(item);
  const price = item.price != null ? `\nPrice: ${item.currency} ${item.price}` : "";
  const ctaByChannel: Record<string, string> = {
    telegram: "Tap to see it here:",
    discord: "Take a look:",
    bluesky: "Check it out:",
    mastodon: "Take a look:",
    webhook: "Link:",
    instagram: "Link in bio / visit:",
    linkedin: "Learn more:",
    pinterest: "See more:",
    goodreads: "Find it here:",
  };
  const cta = ctaByChannel[channel] || "Learn more:";
  return `${hook}\n\n${benefit}${price}\n\n${cta} ${targetUrl}\n\n${tags}`;
}

async function maybeLlmCopy(item: Item, channel: string, targetUrl: string): Promise<string | null> {
  const apiKey = Deno.env.get("LLM_API_KEY") || Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return null;
  const endpoint = Deno.env.get("LLM_API_URL") || "https://api.openai.com/v1/chat/completions";
  const model = Deno.env.get("LLM_MODEL") || "gpt-4o-mini";
  const prompt = `Write a short, non-spammy promotional post for ${channel}.
Item type: ${item.type}
Title: ${item.title}
Description: ${item.description}
Price: ${item.price != null ? item.currency + " " + item.price : "N/A"}
Tags: ${(item.tags || []).join(", ")}
URL: ${targetUrl}
Rules: include a hook, one key benefit, a clear CTA with the URL, and 3-5 relevant hashtags. Keep it under 1200 characters. No hype or fake urgency. Return plain text only.`;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0.7, max_tokens: 300 }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  }
}

async function generateCopy(item: Item, channel: string, targetUrl: string) {
  const llm = await maybeLlmCopy(item, channel, targetUrl);
  return llm || templateCopy(item, channel, targetUrl);
}

async function postTelegram(cfg: Record<string, unknown>, text: string) {
  const token = (cfg.bot_token || Deno.env.get("TELEGRAM_BOT_TOKEN")) as string;
  const chatId = (cfg.chat_id || Deno.env.get("TELEGRAM_CHAT_ID")) as string;
  if (!token || !chatId) throw new Error("Telegram missing bot_token/chat_id");
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: false }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) throw new Error(`Telegram error: ${JSON.stringify(data)}`);
  return data;
}

async function postDiscord(cfg: Record<string, unknown>, text: string) {
  const webhookUrl = (cfg.webhook_url || Deno.env.get("DISCORD_WEBHOOK_URL")) as string;
  if (!webhookUrl) throw new Error("Discord missing webhook_url");
  const res = await fetch(webhookUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: text }) });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Discord error ${res.status}: ${t}`);
  }
  return { ok: true, status: res.status };
}

// Shortens a post to the channel limit without cutting off its link.
function fitPost(text: string, max: number, url: string, urlWeight = url.length) {
  const hasUrl = text.includes(url);
  const length = [...text].length - (hasUrl ? url.length - urlWeight : 0);
  if (length <= max) return text;
  if (!hasUrl) return [...text].slice(0, max - 1).join("").trimEnd() + "\u2026";
  const rest = text.replace(url, "").replace(/\n{3,}/g, "\n\n").trim();
  const head = [...rest].slice(0, Math.max(0, max - urlWeight - 3)).join("").trimEnd();
  return `${head}\u2026\n\n${url}`;
}

// Bluesky accepts pictures up to 1 MB. A bigger or unreadable one is left out and the text still posts.
async function blueskyPicture(service: string, jwt: string, item: Item) {
  if (!item.cover_url || !isSafeHttpUrl(item.cover_url)) return undefined;
  try {
    const img = await fetch(item.cover_url, { signal: AbortSignal.timeout(15000) });
    const type = img.headers.get("content-type") || "";
    if (!img.ok || !/^image\/(jpeg|png|webp)/.test(type) || Number(img.headers.get("content-length") || 0) > 1000000) return undefined;
    const bytes = await img.arrayBuffer();
    if (bytes.byteLength > 1000000) return undefined;
    const res = await fetch(`${service}/xrpc/com.atproto.repo.uploadBlob`, {
      method: "POST",
      headers: { "Content-Type": type, "Authorization": `Bearer ${jwt}` },
      body: bytes,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.blob) return undefined;
    return { $type: "app.bsky.embed.images", images: [{ image: data.blob, alt: item.title }] };
  } catch {
    return undefined;
  }
}

async function postBluesky(cfg: Record<string, unknown>, text: string, url: string, item: Item) {
  const identifier = (cfg.identifier || Deno.env.get("BLUESKY_IDENTIFIER")) as string;
  const password = (cfg.app_password || Deno.env.get("BLUESKY_APP_PASSWORD")) as string;
  const service = ((cfg.service as string) || Deno.env.get("BLUESKY_SERVICE") || "https://bsky.social").replace(/\/$/, "");
  if (!identifier || !password) throw new Error("Bluesky missing identifier/app_password");
  const sessionRes = await fetch(`${service}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  const session = await sessionRes.json().catch(() => ({}));
  if (!sessionRes.ok || !session.accessJwt) throw new Error(`Bluesky auth failed: ${JSON.stringify(session)}`);
  const post = fitPost(text, 300, url);
  // Bluesky only makes a link clickable when its byte range is marked.
  const bytes = (s: string) => new TextEncoder().encode(s).length;
  const at = post.indexOf(url);
  const facets = at < 0 ? [] : [{
    index: { byteStart: bytes(post.slice(0, at)), byteEnd: bytes(post.slice(0, at + url.length)) },
    features: [{ $type: "app.bsky.richtext.facet#link", uri: url }],
  }];
  const embed = await blueskyPicture(service, session.accessJwt, item);
  const postRes = await fetch(`${service}/xrpc/com.atproto.repo.createRecord`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${session.accessJwt}` },
    body: JSON.stringify({
      repo: session.did,
      collection: "app.bsky.feed.post",
      record: { $type: "app.bsky.feed.post", text: post, facets, embed, createdAt: new Date().toISOString() },
    }),
  });
  const data = await postRes.json().catch(() => ({}));
  if (!postRes.ok) throw new Error(`Bluesky post failed: ${JSON.stringify(data)}`);
  return data;
}

async function postMastodon(cfg: Record<string, unknown>, text: string, url: string) {
  const baseUrl = ((cfg.base_url || Deno.env.get("MASTODON_BASE_URL")) as string || "").replace(/\/$/, "");
  const token = (cfg.access_token || Deno.env.get("MASTODON_ACCESS_TOKEN")) as string;
  if (!baseUrl || !token) throw new Error("Mastodon missing base_url/access_token");
  const res = await fetch(`${baseUrl}/api/v1/statuses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
    body: JSON.stringify({ status: fitPost(text, 500, url, 23), visibility: (cfg.visibility as string) || "public" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Mastodon error: ${JSON.stringify(data)}`);
  return data;
}

async function postWebhook(cfg: Record<string, unknown>, payload: unknown) {
  const url = (cfg.webhook_url || Deno.env.get("CUSTOM_WEBHOOK_URL")) as string;
  if (!url) throw new Error("Webhook missing webhook_url");
  let extra = (cfg.headers as Record<string, string>) || {};
  if (typeof cfg.headers_json === "string" && cfg.headers_json.trim()) {
    try { extra = JSON.parse(cfg.headers_json); } catch { throw new Error("Webhook Extra Headers is not valid JSON"); }
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extra },
    body: JSON.stringify(payload),
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Webhook error ${res.status}: ${text}`);
  return { ok: true, status: res.status, body: text.slice(0, 500) };
}

async function publish(channel: Channel, cfg: Record<string, unknown>, text: string, item: Item, targetUrl: string) {
  switch (channel) {
    case "telegram": return await postTelegram(cfg, text);
    case "discord": return await postDiscord(cfg, text);
    case "bluesky": return await postBluesky(cfg, text, targetUrl, item);
    case "mastodon": return await postMastodon(cfg, text, targetUrl);
    case "webhook": return await postWebhook(cfg, { text, item: { id: item.id, title: item.title, type: item.type, url: targetUrl }, channel });
    default: throw new Error(`Unsupported channel: ${channel}`);
  }
}

function buildDigest(item: Item) {
  const manualChannels = ["linkedin", "goodreads"] as const;
  const lines: string[] = [];
  lines.push(`# Daily Marketing Digest`);
  lines.push("");
  lines.push(`Date: ${new Date().toISOString().slice(0, 10)}`);
  lines.push(`Item: ${item.title} (${item.type})`);
  lines.push(`Source URL: ${item.external_url}`);
  lines.push(`Cover: ${item.cover_url || "(none)"}`);
  lines.push("");
  for (const ch of manualChannels) {
    const url = withUtm(item.external_url, ch, item.slug);
    lines.push(`## ${ch[0].toUpperCase() + ch.slice(1)}`);
    lines.push("");
    lines.push("```text");
    lines.push(templateCopy(item, ch, url));
    lines.push("```");
    lines.push("");
    lines.push(`Image URL: ${item.cover_url || "(upload a cover in admin)"}`);
    lines.push(`UTM Link: ${url}`);
    lines.push("");
  }
  return lines.join("\n");
}

// Adds the Android app's origin to ALLOWED_ORIGIN (which may be a comma-separated list).
function serve(handler: (req: Request) => Promise<Response>) {
  Deno.serve(async (req) => {
    const res = await handler(req);
    const allowed = (Deno.env.get("ALLOWED_ORIGIN") || "*").split(",").map((s) => s.trim());
    if (!allowed.includes("*")) {
      const origin = req.headers.get("Origin") || "";
      const ok = [...allowed, "https://appassets.androidplatform.net"].includes(origin);
      res.headers.set("Access-Control-Allow-Origin", ok ? origin : allowed[0]);
      res.headers.append("Vary", "Origin");
    }
    return res;
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // Global kill switch.
  if ((Deno.env.get("KILL_SWITCH") || "").toLowerCase() === "true") {
    return json({ ok: false, error: "KILL_SWITCH is enabled" }, 503);
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";

  const cronHeader = req.headers.get("x-cron-secret") || "";
  const authHeader = req.headers.get("Authorization") || "";
  const isCron = Boolean(CRON_SECRET) && cronHeader === CRON_SECRET;

  // Verify caller: cron secret OR a valid authenticated ADMIN user JWT.
  let callerUserId: string | null = null;
  if (!isCron) {
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error } = await userClient.auth.getUser();
    if (error || !user) return json({ error: "Unauthorized", details: error?.message }, 401);

    // Admin check (server-side, never trust client claims).
    const adminCheck = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: adminRow } = await adminCheck.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (!adminRow) return json({ error: "Forbidden: admin access required" }, 403);
    callerUserId = user.id;
  }

  let body: { dryRun?: boolean; source?: string; itemId?: string } = {};
  try { body = await req.json(); } catch { /* empty body ok */ }
  const dryRun = !!body.dryRun;

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // Advisory lock to prevent double-fire.
  const { data: locked, error: lockErr } = await admin.rpc("try_marketing_run_lock");
  if (lockErr) {
    // If lock function isn't installed yet, fail open for compatibility but log.
    console.warn("lock check failed", lockErr.message);
  } else if (locked === false) {
    return json({ ok: false, error: "Another marketing run is already in progress" }, 409);
  }

  try {
    // Pick the target item.
    let item: Item | null = null;
    if (body.itemId) {
      let q = admin.from("items").select("*").eq("id", body.itemId).eq("status", "active");
      if (callerUserId) q = q.eq("user_id", callerUserId);
      const { data } = await q.maybeSingle();
      item = data as Item | null;
    } else {
      let q = admin
        .from("items")
        .select("*")
        .eq("status", "active")
        .order("last_promoted_at", { ascending: true, nullsFirst: true })
        .order("created_at", { ascending: true })
        .limit(1);
      if (callerUserId) q = q.eq("user_id", callerUserId);
      const { data, error } = await q.maybeSingle();
      if (error) return json({ error: "Failed to fetch item", details: error.message }, 500);
      item = data as Item | null;
    }

    if (!item) return json({ ok: true, message: "No active items to promote.", dryRun, results: [] });

    // Safety: never promote items with unsafe URLs.
    if (!isSafeHttpUrl(item.external_url)) {
      return json({ ok: false, error: "Selected item has an invalid external_url" }, 400);
    }

    // Load channel configs for the item's owner.
    const { data: configs } = await admin.from("channel_configs").select("*").eq("user_id", item.user_id);
    const configMap = new Map<string, ChannelConfig>();
    for (const c of (configs || []) as ChannelConfig[]) configMap.set(c.channel, c);

    const channels: Channel[] = ["telegram", "discord", "bluesky", "mastodon", "webhook"];
    const results: Array<Record<string, unknown>> = [];

    for (const channel of channels) {
      const cfg = configMap.get(channel);
      if (!cfg || !cfg.enabled) {
        // Not written to the logs: a line per switched-off channel every day would bury real failures.
        results.push({ channel, status: "skipped", reason: "disabled_or_not_configured" });
        continue;
      }

      // Server-side daily limit enforcement.
      if (!dryRun) {
        const startOfDay = new Date();
        startOfDay.setUTCHours(0, 0, 0, 0);
        const { count } = await admin
          .from("marketing_logs")
          .select("id", { count: "exact", head: true })
          .eq("channel", channel)
          .eq("status", "sent")
          .gte("created_at", startOfDay.toISOString());
        const limit = Math.max(1, Number(cfg.daily_limit || 1));
        if ((count || 0) >= limit) {
          results.push({ channel, status: "skipped", reason: "daily_limit_reached" });
          await admin.from("marketing_logs").insert({
            item_id: item.id,
            channel,
            status: "skipped",
            generated_copy: null,
            response_meta: { reason: "daily_limit_reached", limit, count },
          });
          continue;
        }
      }

      const targetUrl = withUtm(item.external_url, channel, item.slug);
      const copy = await generateCopy(item, channel, targetUrl);
      if (dryRun) {
        results.push({ channel, status: "draft", copy, targetUrl });
        continue;
      }
      try {
        const response = await publish(channel, (cfg.config_json || {}) as Record<string, unknown>, copy, item, targetUrl);
        await admin.from("marketing_logs").insert({ item_id: item.id, channel, status: "sent", generated_copy: copy, response_meta: { response } });
        results.push({ channel, status: "sent" });
      } catch (err) {
        const message = scrub(err instanceof Error ? err.message : String(err), (cfg.config_json || {}) as Record<string, unknown>);
        await admin.from("marketing_logs").insert({ item_id: item.id, channel, status: "failed", generated_copy: copy, response_meta: { error: message } });
        results.push({ channel, status: "failed", error: message });
      }
    }

    // Manual-platform digest.
    const digest = buildDigest(item);
    if (!dryRun) {
      await admin.from("daily_digests").insert({
        user_id: item.user_id,
        run_date: new Date().toISOString().slice(0, 10),
        markdown_pack: digest,
      });
      await admin.from("items").update({ last_promoted_at: new Date().toISOString() }).eq("id", item.id);
    }

    return json({ ok: true, dryRun, item: { id: item.id, title: item.title, type: item.type, slug: item.slug }, digest, results });
  } finally {
    // Always release lock.
    try {
      await admin.rpc("release_marketing_run_lock");
    } catch (e) {
      console.warn("lock release failed", e);
    }
  }
});

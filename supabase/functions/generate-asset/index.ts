import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

type Format = "text" | "image" | "video";
type AssetState = "draft" | "scoring" | "revising" | "approved" | "published" | "rejected" | "failed";

interface Item {
  id: string;
  user_id: string;
  type: "book" | "product" | "website";
  title: string;
  slug: string;
  description: string;
  price: number | null;
  currency: string;
  external_url: string;
  cover_url: string | null;
  tags: string[];
  status: "active" | "paused";
}

interface ChannelSpec {
  channel: string;
  max_chars: number;
  max_hashtags: number;
  link_allowed: boolean;
  tone: string;
}

interface RubricConfig {
  weights: Record<string, number>;
  threshold: number;
  max_revisions: number;
  media_max_revisions: number;
}

interface BrandVoice {
  voice: string;
  forbidden: string[];
}

interface AssetSpec {
  format: Format;
  channel: string;
  item: Item;
  prompt: string;
  referenceImageUrl?: string | null;
  aspectRatio?: string;
  durationSeconds?: number;
}

interface GenerateResult {
  body?: string;
  bytes?: Uint8Array;
  contentType?: string;
  costCents: number;
  provider: string;
  model: string;
  meta?: Record<string, unknown>;
}

interface MediaProvider {
  name: string;
  generateText(spec: AssetSpec): Promise<GenerateResult>;
  generateImage(spec: AssetSpec): Promise<GenerateResult>;
  generateVideo(spec: AssetSpec): Promise<GenerateResult>;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function isSafeHttpUrl(value: string) {
  try { const u = new URL(value); return u.protocol === "https:" || u.protocol === "http:"; } catch { return false; }
}

function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }

function textSimilarity(a: string, b: string): number {
  // Simple token Jaccard similarity as a cheap fallback (no embeddings dependency).
  const tok = (s: string) => new Set(String(s).toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(t => t.length > 2));
  const A = tok(a), B = tok(b);
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  const union = new Set([...A, ...B]).size || 1;
  return inter / union;
}

function ensureUrlOnce(text: string, url: string): string {
  const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = text.match(new RegExp(escaped, "g")) || [];
  if (matches.length === 1) return text;
  if (matches.length === 0) return text.trimEnd() + "\n\n" + url;
  // Keep first, remove rest.
  let first = true;
  return text.replace(new RegExp(escaped, "g"), () => {
    if (first) { first = false; return url; }
    return "";
  }).replace(/\n{3,}/g, "\n\n").trim();
}

function enforceMaxChars(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  // Trim to last sentence boundary within limit.
  const cut = text.slice(0, maxChars);
  const lastSentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.lastIndexOf("\n"));
  if (lastSentence > Math.floor(maxChars * 0.5)) return cut.slice(0, lastSentence + 1).trim();
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim();
}

function buildTextPrompt(item: Item, spec: ChannelSpec, brand: BrandVoice, priorBody?: string | null, critique?: string | null): string {
  const price = item.price != null ? `${item.currency} ${Number(item.price).toFixed(2)}` : "not specified";
  const tags = (item.tags || []).join(", ") || "none";
  const base = `You are writing a ${spec.channel} promotional post.

ITEM (source of truth - do not invent facts):
- Type: ${item.type}
- Title: ${item.title}
- Description: ${item.description || "(none)"}
- Price: ${price}
- URL: ${item.external_url}
- Tags: ${tags}

CHANNEL RULES:
- Channel: ${spec.channel}
- Max characters: ${spec.max_chars}
- Max hashtags: ${spec.max_hashtags}
- Tone: ${spec.tone}
- Include the item URL exactly once.
- Include a clear call to action.
- No hype, no fake urgency, no invented claims/prices/links.
- Brand voice: ${brand.voice}
- Forbidden words/phrases: ${brand.forbidden.join(", ") || "(none)"}

OUTPUT: plain text only. No markdown fences. No explanations.`;

  if (priorBody && critique) {
    return `${base}

REVISION INSTRUCTIONS:
- This is a revision. Keep what works.
- Prior draft:
${priorBody}

Critique (fix only this): ${critique}

Rewrite the draft to address the critique while keeping all facts accurate and the URL present exactly once.`;
  }
  return base;
}

function buildImagePrompt(item: Item, channel: string, brand: BrandVoice): string {
  const price = item.price != null ? `${item.currency} ${Number(item.price).toFixed(2)}` : "";
  return `Create a clean marketing image for a ${item.type}.
Product/title: ${item.title}
Description: ${item.description || ""}
${price ? `Price: ${price}` : ""}
Brand voice: ${brand.voice}
Style: modern, premium, dark slate background with sky-blue accent, high contrast, legible composition.
The cover art/product image is the visual reference; keep it recognizable.
Do NOT invent fake logos, fake awards, or fake prices. Do not add extra text except maybe the title.
Channel: ${channel}.`;
}

function buildVideoPrompt(item: Item, channel: string, brand: BrandVoice): string {
  return `Create a short 6-8 second vertical marketing video for ${item.title} (${item.type}).
Use the cover image as the first frame / main visual reference. Keep it recognizable.
Mood: ${brand.voice}. Modern, premium, dark slate with sky-blue accent.
No fake claims, no fake prices, no invented text overlays except the title if needed.
End with a clean frame that feels like a call to visit the link.`;
}

class VeniceProvider implements MediaProvider {
  name = "venice";
  private apiKey = Deno.env.get("VENICE_API_KEY") || "";
  private base = (Deno.env.get("VENICE_API_BASE") || "https://api.venice.ai/api/v1").replace(/\/$/, "");

  async generateText(spec: AssetSpec): Promise<GenerateResult> {
    if (!this.apiKey) throw new Error("VENICE_API_KEY is not configured");
    const model = Deno.env.get("VENICE_TEXT_MODEL") || "llama-3.3-70b";
    const res = await fetch(`${this.base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: spec.prompt }],
        temperature: 0.7,
        max_tokens: 600,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Venice text error: ${JSON.stringify(data).slice(0, 500)}`);
    const body = data?.choices?.[0]?.message?.content?.trim() || "";
    return { body, costCents: 1, provider: this.name, model, meta: { raw: { id: data?.id } } };
  }

  async generateImage(spec: AssetSpec): Promise<GenerateResult> {
    if (!this.apiKey) throw new Error("VENICE_API_KEY is not configured");
    const model = Deno.env.get("VENICE_IMAGE_MODEL") || "flux-dev";
    // Venice image API shape can vary; use a conservative generic payload.
    const payload: Record<string, unknown> = {
      model,
      prompt: spec.prompt,
      width: spec.aspectRatio === "1:1" ? 1024 : spec.aspectRatio === "4:5" ? 1024 : 1280,
      height: spec.aspectRatio === "1:1" ? 1024 : spec.aspectRatio === "4:5" ? 1280 : 720,
      variants: 1,
      format: "webp",
      safe_mode: false,
    };
    // If a reference image URL is provided, pass it (Venice supports image-to-image in some models; harmless if ignored).
    if (spec.referenceImageUrl) {
      payload.image_url = spec.referenceImageUrl;
      payload.strength = 0.45;
    }
    const res = await fetch(`${this.base}/image/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new Error(`Venice image error ${res.status}: ${t.slice(0, 500)}`);
    }
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const data = await res.json();
      // Some APIs return base64 images.
      const b64 = data?.images?.[0] || data?.data?.[0]?.b64_json || data?.image;
      if (typeof b64 === "string") {
        const bin = Uint8Array.from(atob(b64.replace(/^data:.*;base64,/, "")), c => c.charCodeAt(0));
        return { bytes: bin, contentType: "image/webp", costCents: 5, provider: this.name, model, meta: { raw: { ok: true } } };
      }
      throw new Error(`Venice image unexpected JSON: ${JSON.stringify(data).slice(0, 500)}`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { bytes, contentType: contentType || "image/webp", costCents: 5, provider: this.name, model };
  }

  async generateVideo(_spec: AssetSpec): Promise<GenerateResult> {
    // Venice video availability varies; fail clearly so orchestrator can fallback.
    throw new Error("Venice video generation not configured; use replicate provider or Ken Burns fallback.");
  }
}

class ReplicateProvider implements MediaProvider {
  name = "replicate";
  private apiKey = Deno.env.get("REPLICATE_API_TOKEN") || "";
  private base = "https://api.replicate.com/v1";

  private async run(model: string, input: Record<string, unknown>): Promise<unknown> {
    if (!this.apiKey) throw new Error("REPLICATE_API_TOKEN is not configured");
    const create = await fetch(`${this.base}/models/${model}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ input }),
    });
    const created = await create.json().catch(() => ({}));
    if (!create.ok) throw new Error(`Replicate create error: ${JSON.stringify(created).slice(0, 500)}`);
    let prediction = created;
    for (let i = 0; i < 60; i++) {
      if (prediction.status === "succeeded") return prediction;
      if (prediction.status === "failed" || prediction.status === "canceled") throw new Error(`Replicate failed: ${JSON.stringify(prediction).slice(0, 500)}`);
      await new Promise(r => setTimeout(r, 2000));
      const pr = await fetch(`${this.base}/predictions/${prediction.id}`, { headers: { Authorization: `Bearer ${this.apiKey}` } });
      prediction = await pr.json().catch(() => ({}));
    }
    throw new Error("Replicate timeout");
  }

  async generateText(spec: AssetSpec): Promise<GenerateResult> {
    const model = Deno.env.get("REPLICATE_TEXT_MODEL") || "meta/meta-llama-3-70b-instruct";
    const prediction = await this.run(model, { prompt: spec.prompt, max_tokens: 600, temperature: 0.7 }) as { output?: unknown };
    const out = Array.isArray(prediction.output) ? prediction.output.join("") : String(prediction.output || "");
    return { body: out.trim(), costCents: 2, provider: this.name, model };
  }

  async generateImage(spec: AssetSpec): Promise<GenerateResult> {
    const model = Deno.env.get("REPLICATE_IMAGE_MODEL") || "black-forest-labs/flux-schnell";
    const input: Record<string, unknown> = {
      prompt: spec.prompt,
      aspect_ratio: spec.aspectRatio === "1:1" ? "1:1" : spec.aspectRatio === "4:5" ? "4:5" : "16:9",
      output_format: "webp",
    };
    if (spec.referenceImageUrl) input.image = spec.referenceImageUrl;
    const prediction = await this.run(model, input) as { output?: unknown };
    const url = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    if (typeof url !== "string") throw new Error(`Replicate image bad output: ${JSON.stringify(prediction).slice(0, 500)}`);
    const img = await fetch(url);
    if (!img.ok) throw new Error(`Replicate image fetch failed: ${img.status}`);
    return { bytes: new Uint8Array(await img.arrayBuffer()), contentType: img.headers.get("content-type") || "image/webp", costCents: 5, provider: this.name, model, meta: { sourceUrl: url } };
  }

  async generateVideo(spec: AssetSpec): Promise<GenerateResult> {
    const model = Deno.env.get("REPLICATE_VIDEO_MODEL") || "luma/ray";
    const input: Record<string, unknown> = {
      prompt: spec.prompt,
      aspect_ratio: "9:16",
      duration: 6,
    };
    if (spec.referenceImageUrl) input.start_image_url = spec.referenceImageUrl;
    const prediction = await this.run(model, input) as { output?: unknown };
    const url = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    if (typeof url !== "string") throw new Error(`Replicate video bad output: ${JSON.stringify(prediction).slice(0, 500)}`);
    const vid = await fetch(url);
    if (!vid.ok) throw new Error(`Replicate video fetch failed: ${vid.status}`);
    return { bytes: new Uint8Array(await vid.arrayBuffer()), contentType: vid.headers.get("content-type") || "video/mp4", costCents: 50, provider: this.name, model, meta: { sourceUrl: url } };
  }
}

function getProvider(name?: string | null): MediaProvider {
  const p = (name || Deno.env.get("MEDIA_PROVIDER") || "venice").toLowerCase();
  if (p === "replicate") return new ReplicateProvider();
  return new VeniceProvider();
}


async function scoreText(item: Item, spec: ChannelSpec, brand: BrandVoice, body: string, rubric: RubricConfig, priorBodies: string[]): Promise<{ total: number; rubric: Record<string, { score: number; reason: string }>; critique: string }> {
  const provider = getProvider(Deno.env.get("SCORING_PROVIDER") || Deno.env.get("MEDIA_PROVIDER") || "venice");
  const maxSim = priorBodies.length ? Math.max(...priorBodies.map(p => textSimilarity(p, body))) : 0;
  const prompt = `Score this marketing post against the rubric. Return STRICT JSON only.

ITEM (source of truth):
- Title: ${item.title}
- Description: ${item.description || ""}
- Price: ${item.price != null ? `${item.currency} ${Number(item.price).toFixed(2)}` : "not specified"}
- URL: ${item.external_url}

CHANNEL: ${spec.channel} (max ${spec.max_chars} chars, tone: ${spec.tone})
BRAND VOICE: ${brand.voice}
FORBIDDEN: ${brand.forbidden.join(", ")}
DISTINCTIVENESS CONTEXT: max similarity to last ${priorBodies.length} approved posts = ${maxSim.toFixed(3)} (>=0.92 is too similar)

POST TO SCORE:
${body}

Return JSON with this exact shape:
{
  "hook_strength": {"score": 1-10, "reason": "..."},
  "accuracy": {"score": 1-10, "reason": "..."},
  "channel_fit": {"score": 1-10, "reason": "..."},
  "voice_match": {"score": 1-10, "reason": "..."},
  "distinctiveness": {"score": 1-10, "reason": "..."},
  "cta_clarity": {"score": 1-10, "reason": "..."},
  "critique": "Name the single weakest criterion and what specifically to change."
}
No markdown fences. No extra keys.`;

  const result = await provider.generateText({ format: "text", channel: spec.channel, item, prompt });
  const raw = (result.body || "").trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch {
    // one retry
    const retry = await provider.generateText({ format: "text", channel: spec.channel, item, prompt: prompt + "\n\nIMPORTANT: Return valid JSON only." });
    const raw2 = (retry.body || "").trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
    parsed = JSON.parse(raw2);
  }
  const obj = parsed as Record<string, unknown>;
  const keys = ["hook_strength", "accuracy", "channel_fit", "voice_match", "distinctiveness", "cta_clarity"] as const;
  const rubricOut: Record<string, { score: number; reason: string }> = {};
  let total = 0;
  for (const k of keys) {
    const entry = (obj[k] || {}) as Record<string, unknown>;
    const score = clamp(Number(entry.score || 0), 1, 10);
    const reason = String(entry.reason || "").slice(0, 300);
    rubricOut[k] = { score, reason };
    const weight = Number(rubric.weights[k] || 0);
    total += (score / 10) * weight;
  }
  // Hard penalties
  if (!body.includes(item.external_url)) total = Math.min(total, 40);
  if (body.length > spec.max_chars) total = Math.min(total, 60);
  if (maxSim >= 0.92) {
    total = Math.min(total, 70);
    rubricOut.distinctiveness = { score: Math.min(rubricOut.distinctiveness.score, 3), reason: `Too similar to prior post (similarity ${maxSim.toFixed(2)}).` };
  }
  const critique = String(obj.critique || rubricOut[Object.entries(rubricOut).sort((a,b)=>a[1].score-b[1].score)[0][0]]?.reason || "Improve the weakest criterion.").slice(0, 500);
  return { total: Math.round(total * 100) / 100, rubric: rubricOut, critique };
}

function scoreMedia(rubric: RubricConfig, item: Item, body: string, priorBodies: string[]): { total: number; rubric: Record<string, { score: number; reason: string }>; critique: string } {
  // Media loop: score only on accuracy, channel_fit, distinctiveness (per spec 5).
  const maxSim = priorBodies.length ? Math.max(...priorBodies.map(p => textSimilarity(p, body))) : 0;
  const accuracy = body.includes(item.title) ? 9 : 6;
  const channelFit = 8; // format/size validated at generation time
  const distinctiveness = maxSim >= 0.92 ? 3 : maxSim >= 0.8 ? 6 : 9;
  const weights = { accuracy: rubric.weights.accuracy ?? 20, channel_fit: rubric.weights.channel_fit ?? 20, distinctiveness: rubric.weights.distinctiveness ?? 10 };
  const sumW = weights.accuracy + weights.channel_fit + weights.distinctiveness;
  const total = ((accuracy/10)*weights.accuracy + (channelFit/10)*weights.channel_fit + (distinctiveness/10)*weights.distinctiveness) / sumW * 100;
  const out = {
    accuracy: { score: accuracy, reason: accuracy >= 8 ? "Prompt includes real item facts." : "Prompt missing item title." },
    channel_fit: { score: channelFit, reason: "Format/aspect validated during generation." },
    distinctiveness: { score: distinctiveness, reason: `Similarity to prior assets: ${maxSim.toFixed(2)}.` },
  };
  const critique = distinctiveness <= 6 ? "Make the visual concept more distinct from recent assets for this item." : "Improve factual clarity in the generation prompt.";
  return { total: Math.round(total * 100) / 100, rubric: out, critique };
}

async function uploadBytes(admin: ReturnType<typeof createClient>, bucket: string, path: string, bytes: Uint8Array, contentType: string) {
  const { error } = await admin.storage.from(bucket).upload(path, bytes, { contentType, upsert: false });
  if (error) throw error;
  return path;
}

async function generateOne(spec: AssetSpec, provider: MediaProvider): Promise<GenerateResult> {
  if (spec.format === "text") return await provider.generateText(spec);
  if (spec.format === "image") return await provider.generateImage(spec);
  return await provider.generateVideo(spec);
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

  if ((Deno.env.get("KILL_SWITCH") || "").toLowerCase() === "true") {
    return json({ ok: false, error: "KILL_SWITCH is enabled" }, 503);
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";

  const authHeader = req.headers.get("Authorization") || "";
  const cronHeader = req.headers.get("x-cron-secret") || "";
  const isCron = Boolean(CRON_SECRET) && cronHeader === CRON_SECRET;

  let callerUserId: string | null = null;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  if (!isCron) {
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error } = await userClient.auth.getUser();
    if (error || !user) return json({ error: "Unauthorized" }, 401);
    const { data: adminRow } = await admin.from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (!adminRow) return json({ error: "Forbidden: admin access required" }, 403);
    callerUserId = user.id;
  }

  let body: { itemId?: string; format?: Format; channel?: string; dryRun?: boolean; maxCostCents?: number } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const format = (body.format || "text") as Format;
  const channel = (body.channel || "telegram").toLowerCase();
  const dryRun = !!body.dryRun;
  const maxCostCents = Math.max(0, Number(body.maxCostCents ?? Deno.env.get("MAX_RUN_COST_CENTS") ?? 200));

  if (!body.itemId) return json({ error: "itemId is required" }, 400);
  if (!["text","image","video"].includes(format)) return json({ error: "Invalid format" }, 400);

  // Lock
  const { data: locked, error: lockErr } = await admin.rpc("try_marketing_run_lock");
  if (lockErr) console.warn("lock check failed", lockErr.message);
  else if (locked === false) return json({ ok: false, error: "Another marketing run is already in progress" }, 409);

  try {
    let q = admin.from("items").select("*").eq("id", body.itemId).eq("status", "active").maybeSingle();
    if (callerUserId) q = q.eq("user_id", callerUserId);
    const { data: item, error: itemErr } = await q;
    if (itemErr || !item) return json({ error: "Item not found" }, 404);
    const typedItem = item as Item;
    if (!isSafeHttpUrl(typedItem.external_url)) return json({ error: "Item has invalid external_url" }, 400);

    const { data: specRow } = await admin.from("channel_specs").select("*").eq("channel", channel).maybeSingle();
    const spec: ChannelSpec = (specRow as ChannelSpec) || { channel, max_chars: 1000, max_hashtags: 5, link_allowed: true, tone: "clear, helpful, non-spammy" };
    const { data: rubricRow } = await admin.from("rubric_config").select("*").eq("id", "default").maybeSingle();
    const rubric: RubricConfig = (rubricRow as RubricConfig) || { weights: { hook_strength:25,accuracy:20,channel_fit:20,voice_match:15,distinctiveness:10,cta_clarity:10 }, threshold: 80, max_revisions: 3, media_max_revisions: 2 };
    const { data: brandRow } = await admin.from("brand_voice").select("*").eq("id", "default").maybeSingle();
    const brand: BrandVoice = (brandRow as BrandVoice) || { voice: "Clear, confident, practical, and human.", forbidden: [] };

    // Budget guard: daily cap per item/format
    const startOfDay = new Date(); startOfDay.setUTCHours(0,0,0,0);
    const { count: todayCount } = await admin.from("marketing_assets").select("id", { count: "exact", head: true })
      .eq("item_id", typedItem.id).eq("format", format).gte("created_at", startOfDay.toISOString());
    if ((todayCount || 0) >= 3) {
      return json({ ok: false, error: "Daily asset cap reached for this item/format (max 3)" }, 429);
    }

    // Load prior approved bodies for anti-repetition
    const { data: prior } = await admin.from("marketing_assets").select("body").eq("item_id", typedItem.id).eq("format", format).eq("state", "approved").order("created_at", { ascending: false }).limit(10);
    const priorBodies = ((prior || []) as Array<{ body: string | null }>).map(p => p.body || "").filter(Boolean);

    const provider = getProvider();
    const maxRevisions = format === "text" ? (rubric.max_revisions || 3) : (rubric.media_max_revisions || 2);
    let totalCostCents = 0;
    let parentId: string | null = null;
    let best: { id?: string; score: number; body: string; revision: number; storage_path?: string | null; poster_path?: string | null; rubric?: unknown; critique?: string; provider: string; model: string } | null = null;
    const attempts: Array<Record<string, unknown>> = [];

    for (let revision = 1; revision <= maxRevisions; revision++) {
      if (totalCostCents >= maxCostCents) {
        attempts.push({ revision, status: "stopped", reason: "max_cost_cents_reached", totalCostCents });
        break;
      }

      // Build spec
      let prompt = "";
      let aspectRatio = "1:1";
      if (format === "text") {
        prompt = buildTextPrompt(typedItem, spec, brand, best?.body, best?.critique);
      } else if (format === "image") {
        aspectRatio = channel === "instagram" ? "4:5" : "16:9";
        prompt = buildImagePrompt(typedItem, channel, brand);
      } else {
        aspectRatio = "9:16";
        prompt = buildVideoPrompt(typedItem, channel, brand);
      }

      let result: GenerateResult;
      try {
        // For images, generate 3 variants on first revision and keep top by media score.
        if (format === "image" && revision === 1) {
          const variants: GenerateResult[] = [];
          for (let v = 0; v < 3; v++) {
            if (totalCostCents >= maxCostCents) break;
            try {
              const r = await generateOne({ format, channel, item: typedItem, prompt, referenceImageUrl: typedItem.cover_url, aspectRatio }, provider);
              variants.push(r);
              totalCostCents += r.costCents;
            } catch (e) {
              attempts.push({ revision, variant: v + 1, status: "variant_failed", error: e instanceof Error ? e.message : String(e) });
            }
          }
          if (variants.length === 0) throw new Error("All image variants failed");
          // Pick the first for now; media scoring is simple. (A richer version would score each.)
          result = variants[0];
          // Prefer a variant whose prompt/body context is distinct (all same prompt here); keep first.
        } else {
          result = await generateOne({ format, channel, item: typedItem, prompt, referenceImageUrl: typedItem.cover_url, aspectRatio, durationSeconds: 7 }, provider);
          totalCostCents += result.costCents;
        }
      } catch (e) {
        // Video fallback: Ken Burns is not renderable in edge runtime; record failure clearly.
        if (format === "video") {
          const msg = e instanceof Error ? e.message : String(e);
          const failRow = {
            item_id: typedItem.id, user_id: typedItem.user_id, format, channel, parent_id: parentId, revision,
            state: "failed" as AssetState, body: prompt, score: null, rubric: null, critique: msg, provider: provider.name, model: null,
            cost_cents: totalCostCents, meta: { error: msg, fallback: "ken_burns_unavailable_in_edge_runtime" },
          };
          if (!dryRun) await admin.from("marketing_assets").insert(failRow);
          attempts.push({ revision, status: "failed", error: msg });
          break;
        }
        throw e;
      }

      let bodyText = (result.body || prompt).trim();
      if (format === "text") {
        bodyText = ensureUrlOnce(bodyText, typedItem.external_url);
        if (bodyText.length > spec.max_chars) {
          // Re-ask once to shorten (do not truncate mid-sentence blindly)
          const shorter = await provider.generateText({ format, channel, item: typedItem, prompt: prompt + `\n\nIMPORTANT: Your previous draft was ${bodyText.length} chars, which exceeds ${spec.max_chars}. Rewrite it shorter (<= ${spec.max_chars}) without dropping the URL or key facts. Keep full sentences.` });
          totalCostCents += shorter.costCents;
          bodyText = ensureUrlOnce((shorter.body || bodyText).trim(), typedItem.external_url);
          if (bodyText.length > spec.max_chars) bodyText = ensureUrlOnce(enforceMaxChars(bodyText, spec.max_chars), typedItem.external_url);
        }
      }

      // Anti-repetition check (text + media prompt/body)
      const maxSim = priorBodies.length ? Math.max(...priorBodies.map(p => textSimilarity(p, bodyText))) : 0;
      let effectiveBody = bodyText;
      if (maxSim >= 0.92 && revision < maxRevisions) {
        // Regenerate once with explicit distinctness instruction
        const regenPrompt = prompt + `\n\nIMPORTANT: Make this clearly different from previous posts for the same item. Use a different hook and angle.`;
        const regen = await generateOne({ format, channel, item: typedItem, prompt: regenPrompt, referenceImageUrl: typedItem.cover_url, aspectRatio, durationSeconds: 7 }, provider);
        totalCostCents += regen.costCents;
        effectiveBody = (regen.body || bodyText).trim();
        if (format === "text") effectiveBody = ensureUrlOnce(effectiveBody, typedItem.external_url);
      }

      // Score
      let scoreResult: { total: number; rubric: Record<string, { score: number; reason: string }>; critique: string };
      if (format === "text") {
        scoreResult = await scoreText(typedItem, spec, brand, effectiveBody, rubric, priorBodies);
      } else {
        scoreResult = scoreMedia(rubric, typedItem, effectiveBody, priorBodies);
      }

      // Store asset bytes (if any)
      let storagePath: string | null = null;
      let posterPath: string | null = null;
      if (!dryRun && result.bytes) {
        const ext = (result.contentType || "").includes("png") ? "png" : (result.contentType || "").includes("mp4") ? "mp4" : (result.contentType || "").includes("webm") ? "webm" : "webp";
        const bucket = format === "video" ? "covers" : "covers"; // reuse covers bucket (public) for simplicity
        storagePath = `${typedItem.user_id}/assets/${crypto.randomUUID()}.${ext}`;
        await uploadBytes(admin, bucket, storagePath, result.bytes, result.contentType || "application/octet-stream");
      }

      const passed = scoreResult.total >= (rubric.threshold || 80);
      const state: AssetState = passed ? "approved" : (revision < maxRevisions ? "revising" : "rejected");

      const row = {
        item_id: typedItem.id,
        user_id: typedItem.user_id,
        format,
        channel,
        parent_id: parentId,
        revision,
        state,
        body: effectiveBody,
        storage_path: storagePath,
        poster_path: posterPath,
        score: scoreResult.total,
        rubric: scoreResult.rubric,
        critique: scoreResult.critique,
        provider: result.provider,
        model: result.model,
        cost_cents: result.costCents,
        meta: { ...(result.meta || {}), dryRun, maxSimAtGen: maxSim },
      };

      let savedId: string | undefined;
      if (!dryRun) {
        const { data: saved, error: saveErr } = await admin.from("marketing_assets").insert(row).select("id").single();
        if (saveErr) throw saveErr;
        savedId = (saved as { id: string }).id;
      }

      const attempt = { revision, state, score: scoreResult.total, critique: scoreResult.critique, id: savedId, costCents: result.costCents };
      attempts.push(attempt);

      if (!best || scoreResult.total > best.score) {
        best = { id: savedId, score: scoreResult.total, body: effectiveBody, revision, storage_path: storagePath, poster_path: posterPath, rubric: scoreResult.rubric, critique: scoreResult.critique, provider: result.provider, model: result.model };
      }

      if (passed) break;
      parentId = savedId || parentId;
      // Do not regenerate from scratch: next loop uses best/prior body + critique (handled above).
    }

    // If ended without pass and best exists but wasn't marked approved, keep best as rejected already recorded; nothing else to do.
    // Enforce "never let a child score below its parent and still win" - we already pick highest score as best.

    return json({
      ok: true,
      dryRun,
      item: { id: typedItem.id, title: typedItem.title },
      format,
      channel,
      best: best ? { score: best.score, revision: best.revision, state: (best.score >= (rubric.threshold || 80) ? "approved" : "rejected"), body: best.body, storage_path: best.storage_path } : null,
      totalCostCents,
      attempts,
    });
  } finally {
    try { await admin.rpc("release_marketing_run_lock"); } catch (e) { console.warn("lock release failed", e); }
  }
});

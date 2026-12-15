/**
 * Auto social posting: draft generation + per-platform payload builders +
 * publishers. Missing token / unapproved app => queued_not_connected,
 * never reported as published. Default mode DRAFT (owner approves).
 */
import { BRAND } from "@shared/brand";

export const PLATFORMS = ["facebook", "instagram", "tiktok", "x", "threads", "pinterest", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface PostDraft { platform: Platform; content: string; hashtags: string; linkUrl?: string; imageUrl?: string }

const TAGS = "#LegzAndCo #WearYourIdentity #CustomApparel #MobileAL #SupportSmallBusiness";

export function generateDrafts(input: {
  topic: string; productName?: string; price?: string; linkUrl?: string; imageUrl?: string; platforms?: Platform[];
}): PostDraft[] {
  const platforms = input.platforms?.length ? input.platforms : [...PLATFORMS];
  const core = input.productName
    ? `${input.topic} — ${input.productName}${input.price ? `, $${input.price}` : ""} at ${BRAND.name}. Custom printed, made to be yours.`
    : `${input.topic} at ${BRAND.name} — custom apparel & design in Mobile, Alabama. ${BRAND.tagline}.`;
  return platforms.map((platform) => {
    let content = core;
    if (platform === "x") content = core.slice(0, 240);
    if (platform === "threads") content = core.slice(0, 480);
    if (platform === "tiktok" || platform === "youtube")
      content = `${core} Watch it come to life — link in bio to order yours.`;
    if (platform === "pinterest") content = `${core} Save this for your next custom tee idea.`;
    return { platform, content, hashtags: platform === "x" ? "#LegzAndCo #CustomApparel" : TAGS, linkUrl: input.linkUrl, imageUrl: input.imageUrl };
  });
}

export function buildPublishRequest(post: PostDraft & { boardId?: string }, env: NodeJS.ProcessEnv = process.env) {
  const v = env.META_GRAPH_VERSION || "v21.0";
  const text = `${post.content}\n${post.hashtags}`.trim();
  switch (post.platform) {
    case "facebook":
      return { url: `https://graph.facebook.com/${v}/${env.META_PAGE_ID}/feed`, token: env.META_PAGE_ACCESS_TOKEN,
        body: { message: text, ...(post.linkUrl ? { link: post.linkUrl } : {}) } };
    case "instagram": // container step; publish step in publishPost
      return { url: `https://graph.facebook.com/${v}/${env.INSTAGRAM_ACCOUNT_ID}/media`, token: env.META_PAGE_ACCESS_TOKEN,
        body: { image_url: post.imageUrl, caption: text } };
    case "threads":
      return { url: `https://graph.threads.net/v1.0/${env.THREADS_USER_ID}/threads`, token: env.THREADS_ACCESS_TOKEN,
        body: { media_type: post.imageUrl ? "IMAGE" : "TEXT", text, ...(post.imageUrl ? { image_url: post.imageUrl } : {}) } };
    case "x":
      return { url: "https://api.x.com/2/tweets", token: env.X_ACCESS_TOKEN, body: { text: post.content } };
    case "tiktok": // Direct Post init (video pull from verified URL); audit required for public
      return { url: "https://open.tiktokapis.com/v2/post/publish/video/init/", token: env.TIKTOK_ACCESS_TOKEN,
        body: { post_info: { title: post.content.slice(0, 2200), privacy_level: env.TIKTOK_PRIVACY_LEVEL || "SELF_ONLY" },
          source_info: { source: "PULL_FROM_URL", video_url: post.imageUrl } } };
    case "pinterest":
      return { url: "https://api.pinterest.com/v5/pins", token: env.PINTEREST_ACCESS_TOKEN,
        body: { board_id: post.boardId || env.PINTEREST_BOARD_ID, title: post.content.slice(0, 100), description: text,
          link: post.linkUrl, media_source: { source_type: "image_url", url: post.imageUrl } } };
    case "youtube":
      // YouTube Data API resumable upload needs OAuth + video file; queue for owner upload.
      return { url: "", token: undefined, body: {} };
  }
}

export type PublishResult = { status: "published" | "queued_not_connected" | "failed"; detail?: string; platformPostId?: string };

export async function publishPost(
  post: PostDraft, env: NodeJS.ProcessEnv = process.env, fetchFn: typeof fetch = fetch,
): Promise<PublishResult> {
  if (post.platform === "youtube")
    return { status: "queued_not_connected", detail: "YouTube Shorts: draft ready — upload the video in YouTube Studio (API upload needs OAuth + audited app)" };
  const req = buildPublishRequest(post, env);
  const missingId =
    (post.platform === "facebook" && !env.META_PAGE_ID) ||
    (post.platform === "instagram" && (!env.INSTAGRAM_ACCOUNT_ID || !post.imageUrl)) ||
    (post.platform === "threads" && !env.THREADS_USER_ID) ||
    (post.platform === "tiktok" && !post.imageUrl) ||
    (post.platform === "pinterest" && (!env.PINTEREST_BOARD_ID || !post.imageUrl));
  if (!req.token || missingId)
    return { status: "queued_not_connected", detail: `${post.platform} not connected (token/app approval/media missing) — draft kept in queue` };
  try {
    const res = await fetchFn(req.url, { method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${req.token}` },
      body: JSON.stringify(req.body) });
    if (!res.ok) return { status: "failed", detail: `${post.platform} API ${res.status}: ${(await res.text()).slice(0, 200)}` };
    const data: any = await res.json().catch(() => ({}));
    // Container platforms need a second publish call
    if (post.platform === "instagram" && data.id) {
      const v = env.META_GRAPH_VERSION || "v21.0";
      const pub = await fetchFn(`https://graph.facebook.com/${v}/${env.INSTAGRAM_ACCOUNT_ID}/media_publish`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${req.token}` },
        body: JSON.stringify({ creation_id: data.id }) });
      if (!pub.ok) return { status: "failed", detail: `instagram publish ${pub.status}` };
      const pd: any = await pub.json().catch(() => ({}));
      return { status: "published", platformPostId: pd.id };
    }
    if (post.platform === "threads" && data.id) {
      const pub = await fetchFn(`https://graph.threads.net/v1.0/${env.THREADS_USER_ID}/threads_publish`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${req.token}` },
        body: JSON.stringify({ creation_id: data.id }) });
      if (!pub.ok) return { status: "failed", detail: `threads publish ${pub.status}` };
      const pd: any = await pub.json().catch(() => ({}));
      return { status: "published", platformPostId: pd.id };
    }
    return { status: "published", platformPostId: data.id || data.data?.id || data.data?.publish_id };
  } catch (e: any) {
    return { status: "failed", detail: String(e?.message ?? e) };
  }
}

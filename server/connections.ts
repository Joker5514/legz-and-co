/**
 * Plug-in connection slots (Randy, Dec 12 2026): company social accounts
 * don't exist yet. Every slot stays open and harmless until Randy creates
 * the account and plugs its credentials into hosting env — then it just
 * works, no code change. This module only reports slot status and the
 * NAMES of missing env vars; it never exposes secret values.
 */
export type ConnectionStatus = "connected" | "ready_to_plug_in" | "manual";

export interface ConnectionSlot {
  id: string;
  label: string;
  status: ConnectionStatus;
  /** Env var names still missing (names only, never values). */
  missingEnv: string[];
  /** What Randy creates first, in plain words. */
  createFirst: string;
  /** Suggested handle to claim (availability unverified). */
  suggestedHandle?: string;
}

interface SlotDef {
  id: string;
  label: string;
  requiredEnv: string[];
  createFirst: string;
  suggestedHandle?: string;
  manual?: boolean;
}

export const CONNECTION_SLOTS: SlotDef[] = [
  { id: "x", label: "X (Twitter)", requiredEnv: ["X_ACCESS_TOKEN"],
    createFirst: "Create the company X account, then a developer app + OAuth2 user token; plug the token into env.",
    suggestedHandle: "@LegzAndCo" },
  { id: "facebook", label: "Facebook Page + Messenger", requiredEnv: ["META_PAGE_ID", "META_PAGE_ACCESS_TOKEN", "META_APP_SECRET", "META_WEBHOOK_VERIFY_TOKEN"],
    createFirst: "Create the Legz and Co Facebook Page + Meta Business app; plug Page id/token/app secret into env.",
    suggestedHandle: "Legz and Co" },
  { id: "instagram", label: "Instagram", requiredEnv: ["INSTAGRAM_ACCOUNT_ID", "META_PAGE_ACCESS_TOKEN"],
    createFirst: "Create the company Instagram (professional), link it to the Facebook Page; plug the account id into env.",
    suggestedHandle: "@legzandco" },
  { id: "threads", label: "Threads", requiredEnv: ["THREADS_USER_ID", "THREADS_ACCESS_TOKEN"],
    createFirst: "Threads profile comes with the Instagram account; add the Threads use case in the Meta app, plug user id + token into env.",
    suggestedHandle: "@legzandco" },
  { id: "tiktok", label: "TikTok", requiredEnv: ["TIKTOK_ACCESS_TOKEN"],
    createFirst: "Create the company TikTok, apply for Content Posting API + audit; plug the token into env (posts stay private SELF_ONLY until audited).",
    suggestedHandle: "@legzandco" },
  { id: "pinterest", label: "Pinterest", requiredEnv: ["PINTEREST_ACCESS_TOKEN", "PINTEREST_BOARD_ID"],
    createFirst: "Create the company Pinterest (business) + a board + app; plug token + board id into env.",
    suggestedHandle: "@legzandco" },
  { id: "youtube", label: "YouTube Shorts", requiredEnv: [], manual: true,
    createFirst: "Create the company YouTube channel; drafts are generated here, upload stays manual in YouTube Studio until an audited OAuth app exists.",
    suggestedHandle: "@LegzAndCo" },
  { id: "whatsapp", label: "WhatsApp", requiredEnv: ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN"],
    createFirst: "Register a WhatsApp business number (Meta Cloud API or Twilio sender); plug phone-number id + token into env." },
  { id: "phone_sms", label: "Phone + SMS (Twilio AI answering)", requiredEnv: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "OWNER_TRANSFER_NUMBER"],
    createFirst: "Buy a Twilio local number (~$1.15/mo), point its voice/SMS webhooks at this site; plug SID/token/numbers into env." },
  { id: "email", label: "Email (Resend)", requiredEnv: ["RESEND_API_KEY", "EMAIL_FROM", "INBOUND_WEBHOOK_SECRET"],
    createFirst: "Verify the sending domain in Resend; plug API key + from-address + inbound secret into env." },
  { id: "square", label: "Square payments", requiredEnv: ["SQUARE_ACCESS_TOKEN", "SQUARE_LOCATION_ID", "SQUARE_WEBHOOK_SIGNATURE_KEY", "SQUARE_WEBHOOK_NOTIFICATION_URL"],
    createFirst: "Create the Square developer app (sandbox first); plug token/location/webhook key into env and set PAYMENT_MODE=square." },
  { id: "llm", label: "AI brain (LLM, optional)", requiredEnv: ["LLM_API_KEY", "LLM_MODEL"],
    createFirst: "Optional: any OpenAI-compatible key. Without it the AI answers from the knowledge base only." },
];

export function connectionStatus(env: NodeJS.ProcessEnv = process.env): ConnectionSlot[] {
  return CONNECTION_SLOTS.map((slot) => {
    const missingEnv = slot.requiredEnv.filter((name) => !env[name]?.trim());
    return {
      id: slot.id,
      label: slot.label,
      status: slot.manual ? "manual" : missingEnv.length === 0 ? "connected" : "ready_to_plug_in",
      missingEnv,
      createFirst: slot.createFirst,
      suggestedHandle: slot.suggestedHandle,
    };
  });
}

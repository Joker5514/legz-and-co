/**
 * Plugin adapter interfaces + stub implementations.
 *
 * Randy owns the orchestration, data and these contracts; providers
 * (Retell/Twilio, Crisp/Tidio, Zernio/Buffer, Ideogram/Recraft,
 * Jiffy/S&S/SanMar) sit behind them and can be swapped without touching
 * core. No vendor SDK is imported here or anywhere in core.
 *
 * Every stub fails explicitly with PRECONDITION_FAILED. Stubs never return
 * fake previews, fake replies, fake prices or fake success. Pure policy
 * helpers (handoff planning, COGS math, spelling QA) live in
 * shared/plugins.ts and work without any provider.
 */
import { TRPCError } from "@trpc/server";
import {
  SUPPLIER_PROVIDERS,
  calculateCogs,
  planCustomerServiceReply,
  type AiCallEvent,
  type CogsInput,
  type CogsResult,
  type CustomerServicePlan,
  type DesignPreviewResult,
  type DesignStudioRequest,
  type OutreachDraft,
  type PluginId,
  type PluginMode,
  type SupplierProviderRecord,
} from "@shared/plugins";
import { assertPluginUsable } from "./registry";

function notImplemented(id: PluginId, provider: string): never {
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `Plugin ${id}: ${provider} adapter is a contract stub — provider is not connected yet, so nothing was sent, generated, posted or ordered.`,
  });
}

type Modes = Record<PluginId, PluginMode>;

// --- Customer service (Crisp primary if SMS mandatory, Tidio lean, internal) ---

export interface CustomerServiceAdapter {
  readonly provider: string;
  planInbound(mode: PluginMode, message: string): CustomerServicePlan;
  /** DRAFT: produce a reply for human approval. AUTO: FAQ-only send. */
  draftReply(modes: Modes, input: { message: string; ticketId?: number }): Promise<{ draft: string }>;
  sendReply(modes: Modes, input: { conversationRef: string; body: string }): Promise<{ sent: true }>;
}

export function createCustomerServiceStub(provider = "crisp"): CustomerServiceAdapter {
  return {
    provider,
    planInbound: (mode, message) => planCustomerServiceReply(mode, message),
    async draftReply(modes) {
      assertPluginUsable("customer_service", modes);
      return notImplemented("customer_service", provider);
    },
    async sendReply(modes) {
      assertPluginUsable("customer_service", modes);
      return notImplemented("customer_service", provider);
    },
  };
}

// --- Suppliers / sourcing (Jiffy + S&S/SanMar trade; POD fallback only) ---

export interface SupplierCatalogItem {
  provider: string;
  sku: string;
  kind: "blank" | "dtf";
  name: string;
  /** Only ever set from a live provider response; stubs never invent it. */
  unitPriceCents: number;
  priceIsLive: true;
}

export interface SupplierAdapter {
  readonly provider: string;
  /** Static sourcing records, clearly labelled estimates — not live prices. */
  providerRecords(): SupplierProviderRecord[];
  calculateCogs(input: CogsInput): CogsResult;
  searchCatalog(modes: Modes, query: { kind: "blank" | "dtf"; search: string }): Promise<SupplierCatalogItem[]>;
  /** Deliberately absent: no placeOrder. Purchases stay a human action. */
}

export function createSupplierStub(provider = "jiffy"): SupplierAdapter {
  return {
    provider,
    providerRecords: () => SUPPLIER_PROVIDERS,
    calculateCogs: (input) => calculateCogs(input),
    async searchCatalog(modes) {
      assertPluginUsable("suppliers", modes);
      return notImplemented("suppliers", provider);
    },
  };
}

// --- Design studio (Ideogram primary, Recraft vector fallback) ---

export interface DesignStudioAdapter {
  readonly provider: string;
  generatePreview(modes: Modes, request: DesignStudioRequest): Promise<DesignPreviewResult>;
}

export function createDesignStudioStub(provider = "ideogram"): DesignStudioAdapter {
  return {
    provider,
    async generatePreview(modes) {
      assertPluginUsable("design_studio", modes);
      return notImplemented("design_studio", provider);
    },
  };
}

// --- AI calls (Retell voice runtime on a Twilio-owned number) ---

export interface AiCallsAdapter {
  readonly provider: string;
  /** Ingest a provider call event into Randy-owned records. */
  handleCallEvent(modes: Modes, event: AiCallEvent): Promise<{ recorded: true }>;
  /** Warm-transfer the caller to the shop cell / owner. */
  warmTransfer(modes: Modes, input: { callId: string; to: string }): Promise<{ transferred: true }>;
  /** Payment is an SMS Square link only — never card details by voice. */
  sendSmsPaymentLink(modes: Modes, input: { callId: string; phone: string; squareLink: string }): Promise<{ sent: true }>;
}

export function createAiCallsStub(provider = "retell"): AiCallsAdapter {
  return {
    provider,
    async handleCallEvent(modes) {
      assertPluginUsable("ai_calls", modes);
      return notImplemented("ai_calls", provider);
    },
    async warmTransfer(modes) {
      assertPluginUsable("ai_calls", modes);
      return notImplemented("ai_calls", provider);
    },
    async sendSmsPaymentLink(modes) {
      assertPluginUsable("ai_calls", modes);
      return notImplemented("ai_calls", provider);
    },
  };
}

// --- Outreach / social / ads (Zernio primary, Buffer fallback) ---

export interface OutreachAdapter {
  readonly provider: string;
  /** Creates a draft only. Posting requires human approval in every mode. */
  createDraft(modes: Modes, draft: OutreachDraft): Promise<{ draftRef: string }>;
  publishApproved(modes: Modes, input: { draftRef: string; approval: "approved" }): Promise<{ posted: true }>;
}

export function createOutreachStub(provider = "zernio"): OutreachAdapter {
  return {
    provider,
    async createDraft(modes) {
      assertPluginUsable("outreach_social_ads", modes);
      return notImplemented("outreach_social_ads", provider);
    },
    async publishApproved(modes) {
      assertPluginUsable("outreach_social_ads", modes);
      return notImplemented("outreach_social_ads", provider);
    },
  };
}

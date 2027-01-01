import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLUGIN_MODES,
  PLUGIN_IDS,
  buildSaveDesignToCart,
  calculateCogs,
  evaluateDesignQa,
  parsePluginModes,
  planCustomerServiceReply,
  type DesignPreviewResult,
  type DesignStudioRequest,
} from "@shared/plugins";
import { buildPluginStatus, validateModeChange } from "./plugins/registry";
import {
  createAiCallsStub,
  createCustomerServiceStub,
  createDesignStudioStub,
  createOutreachStub,
  createSupplierStub,
} from "./plugins/adapters";

const emptyEnv = {} as NodeJS.ProcessEnv;

describe("plugin registry defaults and gates", () => {
  it("defaults every plugin OFF (fail-closed)", () => {
    for (const id of PLUGIN_IDS) expect(DEFAULT_PLUGIN_MODES[id]).toBe("OFF");
    const status = buildPluginStatus(DEFAULT_PLUGIN_MODES, emptyEnv);
    expect(status).toHaveLength(7);
    expect(status.every((p) => p.mode === "OFF" && p.effective === "off")).toBe(true);
    // Blog + Virtual Try-On are internal (no provider env needed);
    // every provider module is unconfigured.
    expect(status.filter((p) => p.id !== "blog" && p.id !== "virtual_try_on").every((p) => p.providerConfigured === false)).toBe(true);
    expect(status.find((p) => p.id === "blog")!.providerConfigured).toBe(true);
    expect(status.find((p) => p.id === "virtual_try_on")!.providerConfigured).toBe(true);
    expect(status.find((p) => p.id === "virtual_try_on")!.customerSurface).toBe("/try-on");
  });

  it("corrupt or partial persisted settings collapse to OFF", () => {
    expect(parsePluginModes("not json")).toEqual(DEFAULT_PLUGIN_MODES);
    expect(parsePluginModes(null)).toEqual(DEFAULT_PLUGIN_MODES);
    expect(parsePluginModes({ modes: { ai_calls: "MAYBE", design_studio: "DRAFT" } })).toEqual({
      ...DEFAULT_PLUGIN_MODES,
      design_studio: "DRAFT",
    });
    expect(parsePluginModes(JSON.stringify({ modes: { suppliers: "AUTO" } })).suppliers).toBe("AUTO");
  });

  it("mode validation rejects unknown ids/modes and unconfigured enablement", () => {
    expect(() => validateModeChange("nope", "OFF", emptyEnv)).toThrow(/Unknown plugin/);
    expect(() => validateModeChange("ai_calls", "ON", emptyEnv)).toThrow(/Invalid plugin mode/);
    expect(() => validateModeChange("design_studio", "DRAFT", emptyEnv)).toThrow(/not configured/);
    expect(validateModeChange("design_studio", "OFF", emptyEnv)).toEqual({
      id: "design_studio",
      mode: "OFF",
    });
    const configured = { IDEOGRAM_API_KEY: "present-but-never-returned" } as NodeJS.ProcessEnv;
    expect(validateModeChange("design_studio", "DRAFT", configured).mode).toBe("DRAFT");
    const status = buildPluginStatus({ ...DEFAULT_PLUGIN_MODES, design_studio: "DRAFT" }, configured);
    const design = status.find((p) => p.id === "design_studio")!;
    expect(design.effective).toBe("ready");
    expect(JSON.stringify(status)).not.toContain("present-but-never-returned");
  });
});

describe("not-configured stubs never fake success", () => {
  it("every adapter throws PRECONDITION_FAILED while OFF", async () => {
    const modes = DEFAULT_PLUGIN_MODES;
    await expect(createCustomerServiceStub().draftReply(modes, { message: "hi" })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    await expect(createSupplierStub().searchCatalog(modes, { kind: "blank", search: "gildan" })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    await expect(
      createDesignStudioStub().generatePreview(modes, {
        prompt: "sunset",
        exactText: "LEGZ",
        style: "vintage",
        size: "M",
        shirtColor: "black",
        placement: "front-center",
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(
      createAiCallsStub().handleCallEvent(modes, { type: "call_started", callId: "c1", at: "2026-12-23T00:00:00Z" }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(
      createOutreachStub().createDraft(modes, { channel: "facebook", body: "hi", approval: "pending" }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("supplier provider records are labelled estimates, not live prices", () => {
    const records = createSupplierStub().providerRecords();
    expect(records.map((r) => r.provider)).toEqual(
      expect.arrayContaining(["jiffy", "ss_activewear", "sanmar", "printify", "printful"]),
    );
    expect(records.every((r) => r.estimateOnly === true)).toBe(true);
  });
});

describe("customer-service policy", () => {
  it("OFF does nothing; DRAFT drafts; AUTO is FAQ-only", () => {
    expect(planCustomerServiceReply("OFF", "what are your hours?").action).toBe("off");
    expect(planCustomerServiceReply("DRAFT", "what are your hours?").action).toBe("draft_reply");
    expect(planCustomerServiceReply("AUTO", "what are your hours?").action).toBe("auto_faq");
  });

  it("money/refund/complaint/order-change always hand off to a human + ticket", () => {
    for (const msg of [
      "I want a refund",
      "you charged my card twice, billing is wrong",
      "this is terrible, I have a complaint",
      "please change my order address",
    ]) {
      const plan = planCustomerServiceReply("AUTO", msg);
      expect(plan.action).toBe("human_handoff");
      expect(plan.createSupportTicket).toBe(true);
      expect(plan.handoffTriggers.length).toBeGreaterThan(0);
    }
  });
});

describe("COGS math", () => {
  it("tee reference: $5.15 COGS at $10 retail = $4.85 / 48.5% margin", () => {
    const result = calculateCogs({
      blankCents: 228,
      printCents: 250,
      packagingCents: 20,
      feesCents: 17,
      retailCents: 1000,
    });
    expect(result.cogsCents).toBe(515);
    expect(result.marginCents).toBe(485);
    expect(result.marginPercent).toBe(48.5);
    expect(result.estimateOnly).toBe(true);
  });

  it("rejects negative or fractional cents", () => {
    expect(() =>
      calculateCogs({ blankCents: -1, printCents: 0, packagingCents: 0, feesCents: 0, retailCents: 1000 }),
    ).toThrow(/non-negative integer/);
    expect(() =>
      calculateCogs({ blankCents: 10.5, printCents: 0, packagingCents: 0, feesCents: 0, retailCents: 1000 }),
    ).toThrow(/non-negative integer/);
  });
});

describe("design studio spelling QA gate", () => {
  const request: DesignStudioRequest = {
    prompt: "retro sunset, arched lettering",
    exactText: "LEGZ & CO. MOBILE AL",
    style: "vintage",
    size: "L",
    shirtColor: "black",
    placement: "front-center",
  };
  const goodPreview: DesignPreviewResult = {
    imageUrl: "https://example.invalid/preview.png",
    transparentPngUrl: "https://example.invalid/print.png",
    spellingReadback: "legz & co. mobile al",
    qaStatus: "pass",
    provider: "ideogram",
  };

  it("passes only when read-back matches exact text and alpha PNG exists", () => {
    expect(evaluateDesignQa(request.exactText, goodPreview).qaStatus).toBe("pass");
    expect(
      evaluateDesignQa(request.exactText, { ...goodPreview, spellingReadback: "LEGZ & CO. MOBIL AL" }).qaStatus,
    ).toBe("fail");
    expect(evaluateDesignQa(request.exactText, { ...goodPreview, transparentPngUrl: "" }).qaStatus).toBe("fail");
    expect(evaluateDesignQa(request.exactText, { ...goodPreview, spellingReadback: "" }).qaStatus).toBe("pending");
  });

  it("save-to-cart preserves personalization and blocks misspellings", () => {
    const line = buildSaveDesignToCart({
      productId: 7,
      variantId: 3,
      request,
      preview: goodPreview,
      personalization: { name: "Randy" },
    });
    expect(line.customizationData).toMatchObject({
      kind: "design_studio",
      exactText: "LEGZ & CO. MOBILE AL",
      size: "L",
      shirtColor: "black",
      placement: "front-center",
      qaStatus: "pass",
      personalization: { name: "Randy" },
    });
    expect(() =>
      buildSaveDesignToCart({
        productId: 7,
        request,
        preview: { ...goodPreview, spellingReadback: "LEGS & CO. MOBILE AL" },
      }),
    ).toThrow(/spelling QA gate/);
  });
});

describe("module registry manifest + blog gating", () => {
  it("every module carries a manifest; admin-only modules have no customer surface", async () => {
    const { PLUGIN_DEFINITIONS } = await import("@shared/plugins");
    for (const def of Object.values(PLUGIN_DEFINITIONS)) {
      expect(def.description.length).toBeGreaterThan(10);
      expect(def.credentialGuidance.length).toBeGreaterThan(10);
    }
    expect(PLUGIN_DEFINITIONS.ai_calls.customerSurface).toBeNull();
    expect(PLUGIN_DEFINITIONS.outreach_social_ads.customerSurface).toBeNull();
    expect(PLUGIN_DEFINITIONS.customer_service.customerSurface).toBeNull();
    expect(PLUGIN_DEFINITIONS.blog.customerSurface).toBe("/blog");
  });

  it("customer surfaces visible only in AUTO+configured", async () => {
    const { publicModuleVisibility } = await import("./plugins/registry");
    const off = publicModuleVisibility(DEFAULT_PLUGIN_MODES, emptyEnv);
    expect(off.every((m) => !m.visible)).toBe(true);
    const draft = publicModuleVisibility({ ...DEFAULT_PLUGIN_MODES, blog: "DRAFT" }, emptyEnv);
    expect(draft.find((m) => m.id === "blog")!.visible).toBe(false);
    const auto = publicModuleVisibility({ ...DEFAULT_PLUGIN_MODES, blog: "AUTO", design_studio: "AUTO" }, emptyEnv);
    expect(auto.find((m) => m.id === "blog")!.visible).toBe(true);
    expect(auto.find((m) => m.id === "design_studio")!.visible).toBe(false); // unconfigured
  });

  it("blog can leave OFF without credentials; slugify is stable", async () => {
    expect(validateModeChange("blog", "AUTO", emptyEnv).mode).toBe("AUTO");
    const { slugify, blogPublicVisible } = await import("./plugins/blog");
    expect(slugify("Hello, Legz & Co!")).toBe("hello-legz-co");
    expect(slugify("!!!")).toBe("post");
    expect(blogPublicVisible("AUTO")).toBe(true);
    expect(blogPublicVisible("DRAFT")).toBe(false);
    expect(blogPublicVisible("OFF")).toBe(false);
  });
});

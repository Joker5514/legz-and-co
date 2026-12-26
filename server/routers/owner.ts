import { z } from "zod";
import {
  adminProcedure,
  publicProcedure,
  router,
  superAdminProcedure,
} from "../_core/trpc";
import {
  createOwnerProduct,
  createOwnerVariant,
  deleteOwnerProduct,
  deleteOwnerVariant,
  getOwnerProduct,
  getOwnerPublishStatus,
  getOwnerStoreSettings,
  getOwnerSummary,
  getPublicStoreStatus,
  importStagingCatalog,
  getPublishHistory,
  listOwnerProducts,
  ownerProductCreateSchema,
  ownerProductUpdateSchema,
  ownerVariantCreateSchema,
  ownerVariantUpdateSchema,
  setOwnerProductStatus,
  setOwnerVariantStatus,
  transitionPublishState,
  updateOwnerProduct,
  updateOwnerStoreSettings,
  updateOwnerVariant,
} from "../ownerSimple";
import { storeSettingsPatchSchema } from "../storeSettings";
import { appearanceSettingsSchema } from "../../shared/appearance";
import {
  getAppearanceSettings,
  resetAppearanceSettings,
  updateAppearanceSettings,
} from "../appearance";

/**
 * Owner Simple Mode API.
 *
 * Heather maps to management_admin; Randy maps to super_admin. Both can use
 * the simple owner actions through adminProcedure. Hard product deletion and
 * full publish snapshots stay super_admin-only tech controls.
 */
const idInput = z.object({ id: z.number().int().positive() });
const reasonInput = z
  .object({ reason: z.string().trim().min(1).max(500).optional() })
  .strict()
  .optional();

export const ownerRouter = router({
  summary: adminProcedure.query(async () => getOwnerSummary()),

  storeStatus: publicProcedure.query(async () => getPublicStoreStatus()),

  products: router({
    list: adminProcedure
      .input(
        z
          .object({
            status: z.enum(["active", "inactive", "archived"]).optional(),
            search: z.string().trim().max(100).optional(),
            limit: z.number().int().min(1).max(100).default(50),
            offset: z.number().int().min(0).default(0),
          })
          .strict()
          .default({ limit: 50, offset: 0 }),
      )
      .query(async ({ input }) => listOwnerProducts(input)),
    get: adminProcedure.input(idInput).query(async ({ input }) => getOwnerProduct(input.id)),
    create: adminProcedure
      .input(ownerProductCreateSchema)
      .mutation(async ({ input, ctx }) => createOwnerProduct(ctx.user, input)),
    update: adminProcedure
      .input(ownerProductUpdateSchema)
      .mutation(async ({ input, ctx }) => updateOwnerProduct(ctx.user, input)),
    archive: adminProcedure
      .input(idInput)
      .mutation(async ({ input, ctx }) =>
        setOwnerProductStatus(ctx.user, input.id, "archived", "OWNER_PRODUCT_ARCHIVE"),
      ),
    restore: adminProcedure
      .input(
        z
          .object({
            id: z.number().int().positive(),
            status: z.enum(["active", "inactive"]).default("inactive"),
          })
          .strict(),
      )
      .mutation(async ({ input, ctx }) =>
        setOwnerProductStatus(ctx.user, input.id, input.status, "OWNER_PRODUCT_RESTORE"),
      ),
    delete: superAdminProcedure
      .input(idInput)
      .mutation(async ({ input, ctx }) => deleteOwnerProduct(ctx.user, input.id)),
    importStaging: adminProcedure.mutation(async ({ ctx }) => importStagingCatalog(ctx.user)),
  }),

  variants: router({
    create: adminProcedure
      .input(ownerVariantCreateSchema)
      .mutation(async ({ input, ctx }) => createOwnerVariant(ctx.user, input)),
    update: adminProcedure
      .input(ownerVariantUpdateSchema)
      .mutation(async ({ input, ctx }) => updateOwnerVariant(ctx.user, input)),
    archive: adminProcedure
      .input(idInput)
      .mutation(async ({ input, ctx }) =>
        setOwnerVariantStatus(ctx.user, input.id, "archived", "OWNER_VARIANT_ARCHIVE"),
      ),
    restore: adminProcedure
      .input(idInput)
      .mutation(async ({ input, ctx }) =>
        setOwnerVariantStatus(ctx.user, input.id, "active", "OWNER_VARIANT_RESTORE"),
      ),
    delete: adminProcedure
      .input(idInput)
      .mutation(async ({ input, ctx }) => deleteOwnerVariant(ctx.user, input.id)),
  }),

  settings: router({
    get: adminProcedure.query(async () => getOwnerStoreSettings()),
    update: adminProcedure
      .input(
        z
          .object({
            patch: storeSettingsPatchSchema,
            confirmStoreRules: z.boolean().default(false),
          })
          .strict(),
      )
      .mutation(async ({ input, ctx }) =>
        updateOwnerStoreSettings(ctx.user, input.patch, input.confirmStoreRules),
      ),
  }),

  /**
   * Store look (fonts/colours/seasonal overlay). Read is public so the
   * storefront can style itself; writes use adminProcedure — owner
   * (management_admin) and developer (super_admin) both qualify.
   */
  appearance: router({
    get: publicProcedure.query(async () => getAppearanceSettings()),
    update: adminProcedure
      .input(appearanceSettingsSchema)
      .mutation(async ({ input, ctx }) => updateAppearanceSettings(ctx.user, input)),
    reset: adminProcedure.mutation(async ({ ctx }) => resetAppearanceSettings(ctx.user)),
  }),

  publish: router({
    status: adminProcedure.query(async () => getOwnerPublishStatus()),
    preview: adminProcedure
      .input(reasonInput)
      .mutation(async ({ input, ctx }) => transitionPublishState(ctx.user, "preview", input?.reason)),
    publish: adminProcedure
      .input(reasonInput)
      .mutation(async ({ input, ctx }) => transitionPublishState(ctx.user, "publish", input?.reason)),
    pause: adminProcedure
      .input(reasonInput)
      .mutation(async ({ input, ctx }) => transitionPublishState(ctx.user, "pause", input?.reason)),
    resume: adminProcedure
      .input(reasonInput)
      .mutation(async ({ input, ctx }) => transitionPublishState(ctx.user, "resume", input?.reason)),
    rollback: adminProcedure
      .input(reasonInput)
      .mutation(async ({ input, ctx }) => transitionPublishState(ctx.user, "rollback", input?.reason)),
    draft: superAdminProcedure
      .input(reasonInput)
      .mutation(async ({ input, ctx }) => transitionPublishState(ctx.user, "draft", input?.reason)),
    history: superAdminProcedure.query(async () => getPublishHistory()),
  }),
});

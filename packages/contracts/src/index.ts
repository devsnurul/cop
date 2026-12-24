export * from "./auth";
export * from "./shareholders";
export * from "./money";
export * from "./accounting";
export * from "./organizations";
export * from "./approvals";
export * from "./permissions";
import { z } from "zod";

export const metaSchema = z.object({ requestId: z.string() });
/** For lists. Send `nextCursor` back as `cursor` for the next page. It is null on the last one. */
export const pageMetaSchema = metaSchema.extend({ nextCursor: z.string().nullable() });

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.array(z.string())),
  }),
  meta: metaSchema,
});
export type ApiError = z.infer<typeof apiErrorSchema>;

const checkSchema = z.enum(["ok", "failed"]);

export const healthResponseSchema = z.object({
  data: z.object({
    status: checkSchema,
    checks: z.object({ database: checkSchema, storage: checkSchema }),
  }),
  meta: metaSchema,
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export * from "./capital";
export * from "./clubs";
export * from "./dates";
export * from "./reports";
export * from "./csv";
export * from "./uploads";
export * from "./platform";
export * from "./api-access";
export * from "./messages";

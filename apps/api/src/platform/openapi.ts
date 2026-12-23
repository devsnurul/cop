import { apiErrorSchema, metaSchema } from "@cop/contracts";
import { z, type ZodType } from "zod";

export const jsonBody = <T extends ZodType>(schema: T) => ({
  body: { required: true as const, content: { "application/json": { schema } } },
});

export const responds = <T extends ZodType>(data: T) => ({
  200: { description: "Success", content: { "application/json": { schema: z.object({ data, meta: metaSchema }) } } },
  default: { description: "Error", content: { "application/json": { schema: apiErrorSchema } } },
});

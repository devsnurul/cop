import { apiErrorSchema, metaSchema, pageMetaSchema } from "@cop/contracts";
import { z, type ZodType } from "zod";

export const jsonBody = <T extends ZodType>(schema: T) => ({
  body: { required: true as const, content: { "application/json": { schema } } },
});

const answers = <T extends ZodType, M extends ZodType>(data: T, meta: M) => ({
  200: { description: "Success", content: { "application/json": { schema: z.object({ data, meta }) } } },
  default: { description: "Error", content: { "application/json": { schema: apiErrorSchema } } },
});
export const responds = <T extends ZodType>(data: T) => answers(data, metaSchema);
export const respondsPage = <T extends ZodType>(item: T) => answers(z.array(item), pageMetaSchema);

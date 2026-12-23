import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { AppError } from "../../platform/errors";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext, mustBeRecent } from "../authentication/session";
import { authorize, requireMember } from "../authorization/access";
import { findShareholder } from "../shareholders/service";
import * as service from "./service";

const base = "/organizations/{orgId}/documents" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const versionParams = one.extend({ version: z.coerce.number().int().min(1) });
const file = z.custom<File>((value) => value instanceof File, "Choose a file.").openapi({ type: "string", format: "binary" });
const upload = <T extends z.ZodRawShape>(shape: T) => ({
  body: { required: true as const, content: { "multipart/form-data": { schema: z.object({ ...shape, file }) } } },
});
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

async function findReadable(c: Context<AppEnv>, documentId: string) {
  const row = await service.findDocument(c.env.DB, c.get("access").orgId, documentId);
  await authorize(c, service.permissionFor(row.kind, "read"), service.targetOf(row));
  return row;
}

export const documents = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: base, summary: "Documents I may see", middleware: requireMember, request: { params: org, query: z.object({ shareholderId: id.optional() }) }, responses: responds(z.array(contracts.documentSchema)) }),
    async (c) => reply(c, await service.listDocuments(c.env.DB, c.get("access"), c.req.valid("query").shareholderId)),
  )
  .openapi(
    createRoute({ method: "post", path: base, summary: "Upload a document", middleware: requireMember, request: { params: org, ...upload(contracts.documentFieldsSchema.shape) }, responses: responds(contracts.createdSchema) }),
    async (c) => {
      const { file: content, ...fields } = c.req.valid("form");
      const { orgId } = c.get("access");
      if ((fields.kind === "organization") === Boolean(fields.shareholderId)) {
        throw new AppError(422, "WRONG_OWNER", "Choose a shareholder, except for a document of the organization.");
      }
      const shareholder = fields.shareholderId ? await findShareholder(c.env.DB, orgId, fields.shareholderId) : null;
      const access = await authorize(c, "document.create", { ownerId: shareholder?.user_id ?? null });
      return reply(c, await service.createDocument(c.env, auditContext(c), access, fields, content));
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/versions`, summary: "Upload a new version", middleware: requireMember, request: { params: one, ...upload({}) }, responses: responds(z.object({ version: z.number() })) }),
    async (c) => {
      const row = await service.findDocument(c.env.DB, c.get("access").orgId, c.req.valid("param").id);
      const access = await authorize(c, "document.create", service.targetOf(row));
      return reply(c, await service.addVersion(c.env, auditContext(c), access, row, c.req.valid("form").file));
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/versions/{version}/review`, summary: "Verify or reject a version", middleware: requireMember, request: { params: versionParams, ...jsonBody(contracts.documentReviewSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const params = c.req.valid("param");
      const { orgId } = c.get("access");
      const row = await service.findDocument(c.env.DB, orgId, params.id);
      const version = await service.findVersion(c.env.DB, orgId, params.id, params.version);
      const access = await authorize(c, service.permissionFor(row.kind, "verify"), {
        ...service.targetOf(row), createdBy: version.uploaded_by, subjectIds: row.owner_id ? [row.owner_id] : [],
      });
      await service.reviewVersion(c.env.DB, auditContext(c), access, params.id, params.version, c.req.valid("json"));
      return reply(c, { done: true as const });
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/versions/{version}/download-link`, summary: "Get a one-minute download link", middleware: requireMember, request: { params: versionParams }, responses: responds(contracts.downloadLinkSchema) }),
    async (c) => {
      const { id: documentId, version } = c.req.valid("param");
      const row = await findReadable(c, documentId);
      if (row.kind === "identity") mustBeRecent(c.get("session"));
      await service.findVersion(c.env.DB, c.get("access").orgId, documentId, version);
      return reply(c, await service.createLink(c.env, auditContext(c), c.get("access"), documentId, version));
    },
  )
  .openapi(
    createRoute({
      method: "get", path: `${base}/{id}/versions/{version}/file`, summary: "Download with a link", middleware: requireMember,
      request: { params: versionParams, query: z.object({ expires: z.coerce.number().int(), signature: z.string().max(100) }) },
      responses: { 200: { description: "The file" } },
    }),
    async (c) => {
      const { id: documentId, version } = c.req.valid("param");
      return service.openFile(c.env, c.get("access"), documentId, version, c.req.valid("query"));
    },
  );

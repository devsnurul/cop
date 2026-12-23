import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { auditInsert } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember, requireMemberRecentCheck } from "../authorization/access";
import { findShareholder, targetOf } from "../shareholders/service";
import { EXPORT_NEEDS, exportRows, fileName, toCsv, tooMany } from "./exports";
import { dashboard, shareholderStatement, statements } from "./statements";

const base = "/organizations/{orgId}" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

export const reporting = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: `${base}/analytics/dashboard`, summary: "Totals, trends, risks and an estimate", middleware: requireMember, request: { params: org }, responses: responds(contracts.dashboardSchema) }),
    async (c) => reply(c, await dashboard(c.env.DB, await authorize(c, "report.read", {}))),
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/reports/statements`, summary: "Income statement, balance sheet and cash flow", middleware: requireMember, request: { params: org, query: contracts.reportRangeSchema }, responses: responds(contracts.financialStatementsSchema) }),
    async (c) => {
      const range = c.req.valid("query");
      const { orgId } = await authorize(c, "report.read", { poolId: range.poolId ?? null });
      return reply(c, await statements(c.env.DB, orgId, range));
    },
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/reports/shareholders/{id}`, summary: "One shareholder's statement", middleware: requireMember, request: { params: org.extend({ id }) }, responses: responds(contracts.shareholderStatementSchema) }),
    async (c) => {
      const { orgId } = c.get("access");
      const person = await findShareholder(c.env.DB, orgId, c.req.valid("param").id);
      const access = await authorize(c, "ownership.read", targetOf(person));
      return reply(c, await shareholderStatement(c.env.DB, access, person));
    },
  )
  .openapi(
    createRoute({
      method: "get", path: `${base}/reports/export/{name}`, summary: "Download a report as CSV", middleware: requireMemberRecentCheck,
      request: { params: org.extend({ name: contracts.exportNameSchema }), query: contracts.reportRangeSchema.omit({ poolId: true }) },
      responses: { 200: { description: "A CSV file", content: { "text/csv": { schema: z.string() } } }, default: responds(z.never()).default },
    }),
    async (c) => {
      const { name } = c.req.valid("param");
      const range = c.req.valid("query");
      if (name !== "audit-log") await authorize(c, "report.export", {});
      const access = await mustHold(c, EXPORT_NEEDS[name]);
      const rows = await exportRows(c.env.DB, access, name, range);
      if (tooMany(rows)) throw new AppError(422, "TOO_MANY_ROWS", "This is more than 20,000 rows. Choose a shorter time.");
      await auditInsert(c.env.DB, auditContext(c), { action: "report.exported", actorId: access.userId, orgId: access.orgId, resourceType: "report", resourceId: name, metadata: { ...range, rows: rows.length - 1 } }).run();
      return c.body(toCsv(rows), 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${fileName(name, access)}"`, "Cache-Control": "private, no-store" }) as never;
    },
  )
  .openapi(
    createRoute({
      method: "get", path: `${base}/audit-logs`, summary: "What happened, newest first", middleware: requireMember,
      request: { params: org, query: z.object({ before: z.iso.datetime().optional(), action: z.string().max(60).optional() }) }, responses: responds(z.array(contracts.auditEventSchema)),
    }),
    async (c) => {
      const { orgId } = await authorize(c, "audit_log.read", {});
      const { before, action } = c.req.valid("query");
      const { results } = await c.env.DB
        .prepare(
          `SELECT a.id, a.created_at, u.name, a.action, a.resource_type, a.resource_id, a.result, a.metadata_json FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
           WHERE a.org_id = ?1 AND a.created_at < ?2 AND (?3 = '' OR a.action LIKE ?3 || '%') ORDER BY a.created_at DESC LIMIT 100`,
        )
        .bind(orgId, before ? Date.parse(before) : Date.now() + 1, (action ?? "").replaceAll("%", ""))
        .all<{ id: string; created_at: number; name: string | null; action: string; resource_type: string | null; resource_id: string | null; result: "ok" | "denied"; metadata_json: string }>();
      return reply(c, results.map((r) => ({
        id: r.id, at: new Date(r.created_at).toISOString(), actorName: r.name, action: r.action, resourceType: r.resource_type, resourceId: r.resource_id, result: r.result, metadata: JSON.parse(r.metadata_json) as Record<string, unknown>,
      })));
    },
  );

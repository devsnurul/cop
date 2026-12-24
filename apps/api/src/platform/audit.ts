export type AuditContext = {
  requestId: string;
  ip: string | null;
  /** The API key or connected app that acted for the person. */
  via?: string | undefined;
};

export type AuditEvent = {
  action: string;
  actorId: string | null;
  orgId?: string;
  resourceType?: string;
  resourceId?: string;
  result?: "ok" | "denied";
  /** Never put secrets, tokens or codes here. */
  metadata?: Record<string, unknown>;
};

/** Returns a statement to include in the same batch as the change it records. */
export function auditInsert(db: D1Database, ctx: AuditContext, event: AuditEvent): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_events
         (id, org_id, actor_id, action, resource_type, resource_id, result, request_id, ip, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      event.orgId ?? null,
      event.actorId,
      event.action,
      event.resourceType ?? null,
      event.resourceId ?? null,
      event.result ?? "ok",
      ctx.requestId,
      ctx.ip,
      JSON.stringify({ ...event.metadata, ...(ctx.via ? { via: ctx.via } : {}) }),
      Date.now(),
    );
}

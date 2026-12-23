import { MAX_FILE_BYTES, type Document, type documentFieldsSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { keyedHash } from "../../platform/crypto";
import { guard, runGuarded } from "../../platform/guard";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";

const LINK_MS = 60_000;
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");

export type DocumentRow = {
  id: string; kind: Document["kind"]; title: string; shareholder_id: string | null; current_version: number; owner_id: string | null;
};
const SELECT = `SELECT d.id, d.kind, d.title, d.shareholder_id, d.current_version, m.user_id AS owner_id FROM documents d
  LEFT JOIN shareholders s ON s.org_id = d.org_id AND s.id = d.shareholder_id
  LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id`;

export const targetOf = (row: DocumentRow) => ({ resourceId: row.id, ownerId: row.owner_id });
/** Identity documents have their own permissions. */
export const permissionFor = (kind: Document["kind"], action: "read" | "verify") =>
  kind === "identity" ? (`identity_document.${action}` as const) : (`document.${action}` as const);

export async function findDocument(db: D1Database, orgId: string, id: string): Promise<DocumentRow> {
  const row = await db.prepare(`${SELECT} WHERE d.org_id = ? AND d.id = ?`).bind(orgId, id).first<DocumentRow>();
  if (!row) throw notFound();
  return row;
}

type VersionRow = {
  document_id: string; version: number; r2_key: string; file_name: string; mime: string; size: number; uploaded_by: string; created_at: number;
};
export async function findVersion(db: D1Database, orgId: string, id: string, version: number): Promise<VersionRow> {
  const row = await db
    .prepare("SELECT * FROM document_versions WHERE org_id = ? AND document_id = ? AND version = ?")
    .bind(orgId, id, version)
    .first<VersionRow>();
  if (!row) throw notFound();
  return row;
}

export async function listDocuments(db: D1Database, access: Access, shareholderId: string | undefined): Promise<Document[]> {
  // shortcut: newest 500 documents only, add paging before an organization has more.
  const { results } = await db
    .prepare(`${SELECT} WHERE d.org_id = ?1 AND (?2 IS NULL OR d.shareholder_id = ?2) ORDER BY d.created_at DESC LIMIT 500`)
    .bind(access.orgId, shareholderId ?? null)
    .all<DocumentRow>();
  const visible = results.filter((row) => decide(access, permissionFor(row.kind, "read"), targetOf(row)).allowed);
  const { results: versions } = await db
    .prepare(
      `SELECT v.*, u.name AS uploader, r.result, r.reason FROM document_versions v JOIN users u ON u.id = v.uploaded_by
       LEFT JOIN document_reviews r ON r.org_id = v.org_id AND r.document_id = v.document_id AND r.version = v.version
       WHERE v.org_id = ? AND v.document_id IN (SELECT value FROM json_each(?)) ORDER BY v.version DESC`,
    )
    .bind(access.orgId, JSON.stringify(visible.map((d) => d.id)))
    .all<VersionRow & { uploader: string; result: "verified" | "rejected" | null; reason: string | null }>();
  return visible.map((d) => ({
    id: d.id, kind: d.kind, title: d.title, shareholderId: d.shareholder_id,
    versions: versions
      .filter((v) => v.document_id === d.id)
      .map((v) => ({
        version: v.version, fileName: v.file_name, mime: v.mime, size: v.size, uploadedByName: v.uploader, at: new Date(v.created_at).toISOString(),
        review: v.result ? { result: v.result, reason: v.reason ?? "" } : null,
      })),
  }));
}

// The first bytes decide the type. The name and type a browser sends are not trusted.
const TYPES = [
  { mime: "application/pdf", start: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: "image/png", start: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: "image/jpeg", start: [0xff, 0xd8, 0xff] },
];

/** Saves the file first, so a record never points to a missing file. */
async function store(env: Env, file: File, save: (stored: { key: string; sha256: string; mime: string }) => Promise<boolean>) {
  if (file.size === 0 || file.size > MAX_FILE_BYTES) throw new AppError(422, "FILE_SIZE", "Choose a file of up to 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = TYPES.find((t) => t.start.every((byte, i) => bytes[i] === byte));
  if (!type) throw new AppError(422, "FILE_TYPE", "Choose a PDF, PNG or JPEG file.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  const key = crypto.randomUUID();
  await env.DOCUMENTS.put(key, bytes, { sha256: digest });
  let saved = false;
  try {
    saved = await save({ key, sha256, mime: type.mime });
  } finally {
    if (!saved) await env.DOCUMENTS.delete(key);
  }
  return saved;
}

const versionInsert = (
  db: D1Database, access: Access, id: string, version: number, file: File, stored: { key: string; sha256: string; mime: string },
) =>
  db
    .prepare(
      `INSERT INTO document_versions (org_id, document_id, version, r2_key, sha256, file_name, mime, size, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(access.orgId, id, version, stored.key, stored.sha256, [...file.name].slice(0, 200).join(""), stored.mime, file.size, access.userId, Date.now());

const uploaded = (db: D1Database, ctx: AuditContext, access: Access, id: string, version: number, sha256: string) =>
  auditInsert(db, ctx, {
    action: "document.uploaded", actorId: access.userId, orgId: access.orgId, resourceType: "document", resourceId: id, metadata: { version, sha256 },
  });

export async function createDocument(env: Env, ctx: AuditContext, access: Access, input: z.output<typeof documentFieldsSchema>, file: File) {
  const id = crypto.randomUUID();
  const { DB: db } = env;
  await store(env, file, async (stored) => {
    await db.batch([
      db
        .prepare("INSERT INTO documents (org_id, id, kind, title, shareholder_id, current_version, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)")
        .bind(access.orgId, id, input.kind, input.title, input.shareholderId ?? null, Date.now()),
      versionInsert(db, access, id, 1, file, stored),
      uploaded(db, ctx, access, id, 1, stored.sha256),
    ]);
    return true;
  });
  return { id };
}

export async function addVersion(env: Env, ctx: AuditContext, access: Access, row: DocumentRow, file: File) {
  const { DB: db } = env;
  const version = row.current_version + 1;
  const saved = await store(env, file, (stored) =>
    runGuarded(db, [
      guard(db, "EXISTS (SELECT 1 FROM documents WHERE org_id = ? AND id = ? AND current_version = ?)", access.orgId, row.id, row.current_version),
      versionInsert(db, access, row.id, version, file, stored),
      db.prepare("UPDATE documents SET current_version = ? WHERE org_id = ? AND id = ?").bind(version, access.orgId, row.id),
      uploaded(db, ctx, access, row.id, version, stored.sha256),
    ]),
  );
  if (!saved) throw new AppError(409, "CHANGED", "Someone else just added a version. Refresh and try again.");
  return { version };
}

export async function reviewVersion(
  db: D1Database, ctx: AuditContext, access: Access, id: string, version: number, input: { result: "verified" | "rejected"; reason: string },
) {
  const saved = await runGuarded(db, [
    guard(db, "NOT EXISTS (SELECT 1 FROM document_reviews WHERE org_id = ? AND document_id = ? AND version = ?)", access.orgId, id, version),
    db
      .prepare("INSERT INTO document_reviews (org_id, document_id, version, result, reason, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(access.orgId, id, version, input.result, input.reason, access.userId, Date.now()),
    auditInsert(db, ctx, {
      action: `document.${input.result}`, actorId: access.userId, orgId: access.orgId, resourceType: "document", resourceId: id, metadata: { version },
    }),
  ]);
  if (!saved) throw new AppError(409, "ALREADY_REVIEWED", "This version was already reviewed. Upload a new version to review again.");
}

const sign = (env: Env, access: Access, id: string, version: number, expires: number) =>
  keyedHash(env.AUTH_SECRET, JSON.stringify(["document-link", access.orgId, id, version, access.userId, expires]));

/** The link works for one minute, and only for the person who asked. */
export async function createLink(env: Env, ctx: AuditContext, access: Access, id: string, version: number) {
  const expires = Date.now() + LINK_MS;
  const query = new URLSearchParams({ expires: String(expires), signature: await sign(env, access, id, version, expires) });
  await auditInsert(env.DB, ctx, {
    action: "document.download_link", actorId: access.userId, orgId: access.orgId, resourceType: "document", resourceId: id, metadata: { version },
  }).run();
  return { url: `/api/v1/organizations/${access.orgId}/documents/${id}/versions/${version}/file?${query.toString()}` };
}

export async function openFile(env: Env, access: Access, id: string, version: number, link: { expires: number; signature: string }): Promise<Response> {
  const encoder = new TextEncoder();
  const [expected, given] = [encoder.encode(await sign(env, access, id, version, link.expires)), encoder.encode(link.signature)];
  if (link.expires < Date.now() || expected.length !== given.length || !crypto.subtle.timingSafeEqual(expected, given)) {
    throw new AppError(403, "LINK_EXPIRED", "This download link is no longer valid. Ask for a new one.");
  }
  const row = await findVersion(env.DB, access.orgId, id, version);
  const object = await env.DOCUMENTS.get(row.r2_key);
  if (!object) throw new Error(`File missing for document ${id} version ${version}`);
  return new Response(object.body, {
    headers: {
      "Content-Type": row.mime,
      "Content-Length": String(row.size),
      // Always a download, never shown on our own domain.
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.file_name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16)}`)}`,
    },
  });
}

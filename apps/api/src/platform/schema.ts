import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const outbox = sqliteTable(
  "outbox",
  {
    id: text("id").primaryKey(),
    topic: text("topic").notNull(),
    payloadJson: text("payload_json").notNull(),
    status: text("status", { enum: ["pending", "sent", "done"] }).notNull().default("pending"),
    availableAt: integer("available_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("outbox_status_available").on(t.status, t.availableAt)],
);

const time = (name: string) => integer(name, { mode: "timestamp_ms" });

// Property names in the next four tables are the ones Better Auth expects.

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  status: text("status", { enum: ["active", "deactivated"] }).notNull().default("active"),
  // Not used since 2FA became optional (ADR-0009). Kept, because removing a column from a live table is not worth the risk.
  mfaSetupRequired: integer("mfa_setup_required", { mode: "boolean" }).notNull().default(false),
  createdAt: time("created_at").notNull(),
  updatedAt: time("updated_at").notNull(),
}, (t) => [index("users_created").on(t.createdAt, t.id)]);

export const authAccounts = sqliteTable(
  "auth_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    providerId: text("provider").notNull(),
    accountId: text("provider_subject").notNull(),
    password: text("password_hash"),
    // Provider tokens are never needed after sign-in, so they are always stored as null.
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: time("access_token_expires_at"),
    refreshTokenExpiresAt: time("refresh_token_expires_at"),
    scope: text("scope"),
    createdAt: time("created_at").notNull(),
    updatedAt: time("updated_at").notNull(),
  },
  (t) => [uniqueIndex("auth_accounts_identity").on(t.providerId, t.accountId), index("auth_accounts_user").on(t.userId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    token: text("token_hash").notNull().unique(),
    expiresAt: time("expires_at").notNull(),
    mfaVerifiedAt: time("mfa_verified_at"),
    // Last password or 2FA check in this session. Sensitive actions need a recent one.
    verifiedAt: time("verified_at"),
    ipAddress: text("ip"),
    userAgent: text("user_agent"),
    createdAt: time("created_at").notNull(),
    updatedAt: time("updated_at").notNull(),
  },
  (t) => [index("sessions_user").on(t.userId)],
);

export const verifications = sqliteTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier_hash").notNull(),
    value: text("value").notNull(),
    expiresAt: time("expires_at").notNull(),
    createdAt: time("created_at").notNull(),
    updatedAt: time("updated_at").notNull(),
  },
  (t) => [index("verifications_identifier").on(t.identifier)],
);

export const totpCredentials = sqliteTable("totp_credentials", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  secretCiphertext: text("secret_ciphertext").notNull(),
  confirmedAt: integer("confirmed_at"),
  lastUsedStep: integer("last_used_step"),
  createdAt: integer("created_at").notNull(),
});

export const recoveryCodes = sqliteTable(
  "recovery_codes",
  {
    codeHash: text("code_hash").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    usedAt: integer("used_at"),
  },
  (t) => [index("recovery_codes_user").on(t.userId)],
);

export const attemptLocks = sqliteTable("attempt_locks", {
  key: text("key").primaryKey(),
  failedCount: integer("failed_count").notNull(),
  lockedUntil: integer("locked_until"),
  updatedAt: integer("updated_at").notNull(),
});

export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    id: text("id").primaryKey(),
    emailHash: text("email_hash").notNull(),
    ip: text("ip"),
    outcome: text("outcome", { enum: ["success", "failed", "locked", "unverified"] }).notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("login_attempts_created").on(t.createdAt)],
);

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id"),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    resourceType: text("resource_type"),
    resourceId: text("resource_id"),
    result: text("result", { enum: ["ok", "denied"] }).notNull(),
    requestId: text("request_id"),
    ip: text("ip"),
    metadataJson: text("metadata_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("audit_events_org").on(t.orgId, t.createdAt),
    index("audit_events_actor").on(t.actorId, t.createdAt),
    index("audit_events_active").on(t.createdAt, t.actorId),
    // Must stay the same text as PLATFORM_EVENTS in platform-administration/service.ts, or the platform log reads every event.
    index("audit_events_platform").on(t.createdAt, t.id).where(sql.raw("(org_id IS NULL OR action IN ('organization.suspended', 'organization.activated') OR (action >= 'platform.' AND action < 'platform/'))")),
  ],
);

/** What an organization may use. Triggers in migration 0012 refuse more than the limits. No billing: the price is only a note. */
export const plans = sqliteTable("plans", {
  key: text("key").primaryKey(),
  name: text("name").notNull(),
  maxMembers: integer("max_members").notNull(),
  maxFunds: integer("max_funds").notNull(),
  maxStorageBytes: integer("max_storage_bytes").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  /** In poisha. Null when no price is decided. */
  price: integer("price"),
  createdAt: integer("created_at").notNull(),
});

export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
  timezone: text("timezone").notNull().default("Asia/Dhaka"),
  requireMfa: integer("require_mfa", { mode: "boolean" }).notNull().default(false),
    maxValuationDays: integer("max_valuation_days").notNull().default(90),
  // No foreign key: SQLite can't add one with a default to an existing table. Plans are never deleted, and an unknown plan allows nothing.
  planKey: text("plan_key").notNull().default("free"),
  kind: text("kind", { enum: ["investment", "sports_club", "club", "association", "other"] }).notNull().default("investment"),
  featuresJson: text("features_json").notNull().default('["investing"]'),
  createdAt: integer("created_at").notNull(),
}, (t) => [index("organizations_created").on(t.createdAt, t.id)]);

const orgId = () => text("org_id").notNull().references(() => organizations.id);
const scopeColumns = {
  scopeType: text("scope_type", { enum: ["organization", "pool", "investment", "resource"] }).notNull(),
  scopeId: text("scope_id"),
};

export const memberships = sqliteTable(
  "memberships",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    userId: text("user_id").notNull().references(() => users.id),
    status: text("status", { enum: ["active", "suspended", "ended"] }).notNull(),
    department: text("department"),
    joinedAt: integer("joined_at").notNull(),
    endedAt: integer("ended_at"),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] }), uniqueIndex("memberships_org_user").on(t.orgId, t.userId), index("memberships_user").on(t.userId)],
);

export const roles = sqliteTable(
  "roles",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    // Built-in roles have a key. Their permissions are defined in code, so an update reaches every organization.
    systemKey: text("system_key"),
    parentRoleId: text("parent_role_id"),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("roles_org_name").on(t.orgId, t.name),
    uniqueIndex("roles_org_system_key").on(t.orgId, t.systemKey),
    foreignKey({ columns: [t.orgId, t.parentRoleId], foreignColumns: [t.orgId, t.id] }),
  ],
);

export const rolePermissions = sqliteTable(
  "role_permissions",
  {
    orgId: text("org_id").notNull(),
    roleId: text("role_id").notNull(),
    permission: text("permission").notNull(),
    effect: text("effect", { enum: ["allow", "deny"] }).notNull(),
    conditionsJson: text("conditions_json").notNull().default("{}"),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.roleId, t.permission, t.effect] }),
    foreignKey({ columns: [t.orgId, t.roleId], foreignColumns: [roles.orgId, roles.id] }).onDelete("cascade"),
  ],
);

export const membershipRoles = sqliteTable(
  "membership_roles",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    membershipId: text("membership_id").notNull(),
    roleId: text("role_id").notNull(),
    ...scopeColumns,
    expiresAt: integer("expires_at"),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("membership_roles_member").on(t.orgId, t.membershipId),
    foreignKey({ columns: [t.orgId, t.membershipId], foreignColumns: [memberships.orgId, memberships.id] }),
    foreignKey({ columns: [t.orgId, t.roleId], foreignColumns: [roles.orgId, roles.id] }),
  ],
);

export const permissionGrants = sqliteTable(
  "permission_grants",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    membershipId: text("membership_id").notNull(),
    permission: text("permission").notNull(),
    effect: text("effect", { enum: ["allow", "deny"] }).notNull(),
    ...scopeColumns,
    conditionsJson: text("conditions_json").notNull().default("{}"),
    expiresAt: integer("expires_at"),
    grantedBy: text("granted_by").notNull().references(() => users.id),
    reason: text("reason").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("permission_grants_member").on(t.orgId, t.membershipId),
    foreignKey({ columns: [t.orgId, t.membershipId], foreignColumns: [memberships.orgId, memberships.id] }),
  ],
);

/** An insert that fails its check stops the whole batch. See DATABASE_DESIGN.md, section 4. */
export const guard = sqliteTable("guard", { ok: integer("ok").notNull() }, (t) => [check("guard_ok", sql`${t.ok} = 1`)]);

export const platformAdmins = sqliteTable("platform_admins", {
  userId: text("user_id").primaryKey().references(() => users.id),
  createdAt: integer("created_at").notNull(),
});

export const emailChanges = sqliteTable(
  "email_changes",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id),
    oldEmail: text("old_email").notNull(),
    newEmail: text("new_email").notNull(),
    confirmHash: text("confirm_hash").notNull().unique(),
    cancelHash: text("cancel_hash").notNull().unique(),
    status: text("status", { enum: ["pending", "done", "cancelled"] }).notNull(),
    confirmedAt: integer("confirmed_at"),
    availableAt: integer("available_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("email_changes_one_pending").on(t.userId).where(sql`${t.status} = 'pending'`),
    index("email_changes_due").on(t.status, t.availableAt),
  ],
);

export const accountRecoveries = sqliteTable(
  "account_recoveries",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id),
    status: text("status", { enum: ["requested", "waiting", "done", "stopped"] }).notNull(),
    evidenceNote: text("evidence_note"),
    approvedBy1: text("approved_by_1").references(() => users.id),
    approvedBy2: text("approved_by_2").references(() => users.id),
    stopHash: text("stop_hash").unique(),
    availableAt: integer("available_at"),
    completedAt: integer("completed_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("account_recoveries_one_open").on(t.userId).where(sql`${t.status} IN ('requested', 'waiting')`),
    index("account_recoveries_due").on(t.status, t.availableAt),
    check("account_recoveries_two_people", sql`${t.approvedBy1} <> ${t.approvedBy2} AND ${t.approvedBy1} <> ${t.userId} AND ${t.approvedBy2} <> ${t.userId}`),
  ],
);

/** Every version is kept. The highest version of an operation is in force. */
export const approvalPolicies = sqliteTable(
  "approval_policies",
  {
    orgId: orgId(),
    operation: text("operation").notNull(),
    version: integer("version").notNull(),
    tiersJson: text("tiers_json").notNull(),
    requestId: text("request_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.operation, t.version] })],
);

export const approvalRequests = sqliteTable(
  "approval_requests",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    operation: text("operation").notNull(),
    // The exact content being approved, and the steps in force when it was made. Triggers keep both fixed.
    payloadJson: text("payload_json").notNull(),
    stepsJson: text("steps_json").notNull(),
    subjectIdsJson: text("subject_ids_json").notNull(),
    amount: integer("amount"),
    status: text("status", { enum: ["pending", "approved", "rejected", "cancelled"] }).notNull().default("pending"),
    currentStep: integer("current_step").notNull().default(0),
    stepStartedAt: integer("step_started_at").notNull(),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
    remindedAt: integer("reminded_at"),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("approval_requests_status").on(t.orgId, t.status, t.createdAt),
    index("approval_requests_pending").on(t.stepStartedAt).where(sql`${t.status} = 'pending'`),
  ],
);

export const approvalDecisions = sqliteTable(
  "approval_decisions",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    requestId: text("request_id").notNull(),
    stepNo: integer("step_no").notNull(),
    actorId: text("actor_id").notNull().references(() => users.id),
    // Whose authority is used: the actor, or the person who delegated to them.
    authorityId: text("authority_id").notNull().references(() => users.id),
    decision: text("decision", { enum: ["approve", "reject"] }).notNull(),
    reason: text("reason").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("approval_decisions_actor").on(t.orgId, t.requestId, t.actorId),
    uniqueIndex("approval_decisions_authority").on(t.orgId, t.requestId, t.authorityId),
    foreignKey({ columns: [t.orgId, t.requestId], foreignColumns: [approvalRequests.orgId, approvalRequests.id] }),
  ],
);

export const approvalDelegations = sqliteTable(
  "approval_delegations",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    fromMembershipId: text("from_membership_id").notNull(),
    toMembershipId: text("to_membership_id").notNull(),
    operation: text("operation"),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("approval_delegations_to").on(t.orgId, t.toMembershipId),
    foreignKey({ columns: [t.orgId, t.fromMembershipId], foreignColumns: [memberships.orgId, memberships.id] }),
    foreignKey({ columns: [t.orgId, t.toMembershipId], foreignColumns: [memberships.orgId, memberships.id] }),
  ],
);

export const membershipApplications = sqliteTable(
  "membership_applications",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    userId: text("user_id").notNull().references(() => users.id),
    approvalRequestId: text("approval_request_id").notNull(),
    status: text("status", { enum: ["submitted", "info_requested", "approved", "rejected", "withdrawn"] }).notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("membership_applications_one_open").on(t.orgId, t.userId).where(sql`${t.status} IN ('submitted', 'info_requested')`),
    index("membership_applications_user").on(t.userId),
    foreignKey({ columns: [t.orgId, t.approvalRequestId], foreignColumns: [approvalRequests.orgId, approvalRequests.id] }),
  ],
);

export const applicationMessages = sqliteTable(
  "application_messages",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    applicationId: text("application_id").notNull(),
    authorId: text("author_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("application_messages_application").on(t.orgId, t.applicationId),
    foreignKey({ columns: [t.orgId, t.applicationId], foreignColumns: [membershipApplications.orgId, membershipApplications.id] }),
  ],
);

/** Links that let someone join. Only the hash of the token is kept. */
export const invitations = sqliteTable(
  "invitations",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    // No foreign key, so a role can still be deleted. The link then stops working.
    roleId: text("role_id"),
    maxUses: integer("max_uses").notNull(),
    uses: integer("uses").notNull().default(0),
    expiresAt: integer("expires_at").notNull(),
    revokedAt: integer("revoked_at"),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("invitations_latest").on(t.orgId, t.createdAt),
    check("invitations_uses", sql`${t.uses} <= ${t.maxUses}`),
  ],
);

export const shareholders = sqliteTable(
  "shareholders",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    // Null for someone without an account. A member is not a shareholder until this record is approved.
    membershipId: text("membership_id"),
    kind: text("kind", { enum: ["person", "entity"] }).notNull(),
    legalName: text("legal_name").notNull(),
    identityNumber: text("identity_number").notNull(),
    status: text("status", { enum: ["pending", "active", "rejected"] }).notNull(),
    approvalRequestId: text("approval_request_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("shareholders_membership").on(t.orgId, t.membershipId).where(sql`${t.status} <> 'rejected'`),
    foreignKey({ columns: [t.orgId, t.membershipId], foreignColumns: [memberships.orgId, memberships.id] }),
    foreignKey({ columns: [t.orgId, t.approvalRequestId], foreignColumns: [approvalRequests.orgId, approvalRequests.id] }),
  ],
);

export const shareholderRepresentatives = sqliteTable(
  "shareholder_representatives",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    shareholderId: text("shareholder_id").notNull(),
    kind: text("kind", { enum: ["nominee", "authorized"] }).notNull(),
    name: text("name").notNull(),
    relation: text("relation").notNull(),
    shareBp: integer("share_bp"),
    createdAt: integer("created_at").notNull(),
    endedAt: integer("ended_at"),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("shareholder_representatives_shareholder").on(t.orgId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
  ],
);

export const documents = sqliteTable(
  "documents",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    kind: text("kind", { enum: ["identity", "agreement", "organization", "other"] }).notNull(),
    title: text("title").notNull(),
    shareholderId: text("shareholder_id"),
    currentVersion: integer("current_version").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("documents_shareholder").on(t.orgId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
  ],
);

export const documentVersions = sqliteTable(
  "document_versions",
  {
    orgId: text("org_id").notNull(),
    documentId: text("document_id").notNull(),
    version: integer("version").notNull(),
    // Random, so it says nothing about the content.
    r2Key: text("r2_key").notNull(),
    sha256: text("sha256").notNull(),
    fileName: text("file_name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    uploadedBy: text("uploaded_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.documentId, t.version] }),
    foreignKey({ columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
  ],
);

export const documentReviews = sqliteTable(
  "document_reviews",
  {
    orgId: text("org_id").notNull(),
    documentId: text("document_id").notNull(),
    version: integer("version").notNull(),
    result: text("result", { enum: ["verified", "rejected"] }).notNull(),
    reason: text("reason").notNull(),
    actorId: text("actor_id").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.documentId, t.version] }),
    foreignKey({ columns: [t.orgId, t.documentId, t.version], foreignColumns: [documentVersions.orgId, documentVersions.documentId, documentVersions.version] }),
  ],
);

export const agreements = sqliteTable(
  "agreements",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    shareholderId: text("shareholder_id").notNull(),
    title: text("title").notNull(),
    // The exact file that was signed. A later version does not change what was agreed.
    documentId: text("document_id").notNull(),
    documentVersion: integer("document_version").notNull(),
    signedOn: text("signed_on").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("agreements_shareholder").on(t.orgId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    foreignKey({ columns: [t.orgId, t.documentId, t.documentVersion], foreignColumns: [documentVersions.orgId, documentVersions.documentId, documentVersions.version] }),
  ],
);

// ---- Ledger and ownership. The triggers in migration 0007 come from design-checks/ledger.sql, which has its own test. ----

const wholeNumber = (name: string, column: string, rule: string) => check(name, sql.raw(`typeof(${column}) = 'integer' AND ${column} ${rule}`));

export const financialPeriods = sqliteTable(
  "financial_periods",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    reopenApprovalId: text("reopen_approval_id"),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] }), check("financial_periods_dates", sql`start_date <= end_date`)],
);

export const accounts = sqliteTable(
  "accounts",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    type: text("type", { enum: ["asset", "liability", "equity", "income", "expense"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] }), uniqueIndex("accounts_code").on(t.orgId, t.code)],
);

/** Which account each business event posts to. */
export const accountMappings = sqliteTable(
  "account_mappings",
  { orgId: orgId(), eventKey: text("event_key").notNull(), accountId: text("account_id").notNull() },
  (t) => [
    primaryKey({ columns: [t.orgId, t.eventKey] }),
    foreignKey({ columns: [t.orgId, t.accountId], foreignColumns: [accounts.orgId, accounts.id] }),
  ],
);

export const pools = sqliteTable(
  "pools",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["fund", "direct"] }).notNull(),
    ownershipMode: text("ownership_mode", { enum: ["fixed", "dynamic"] }).notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] })],
);

export const journalEntries = sqliteTable(
  "journal_entries",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    entryNo: integer("entry_no").notNull(),
    periodId: text("period_id").notNull(),
    entryDate: text("entry_date").notNull(),
    status: text("status", { enum: ["draft", "posted"] }).notNull().default("draft"),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    reversalOf: text("reversal_of"),
    idempotencyKey: text("idempotency_key").notNull(),
    description: text("description").notNull(),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("journal_entries_no").on(t.orgId, t.entryNo),
    uniqueIndex("journal_entries_key").on(t.orgId, t.idempotencyKey),
    uniqueIndex("journal_entries_reversal").on(t.orgId, t.reversalOf),
    index("journal_entries_draft").on(t.orgId).where(sql`status <> 'posted'`),
    foreignKey({ columns: [t.orgId, t.periodId], foreignColumns: [financialPeriods.orgId, financialPeriods.id] }),
    foreignKey({ columns: [t.orgId, t.reversalOf], foreignColumns: [t.orgId, t.id] }),
  ],
);

export const journalLines = sqliteTable(
  "journal_lines",
  {
    orgId: text("org_id").notNull(),
    entryId: text("entry_id").notNull(),
    lineNo: integer("line_no").notNull(),
    accountId: text("account_id").notNull(),
    poolId: text("pool_id"),
    investmentId: text("investment_id"),
    shareholderId: text("shareholder_id"),
    debit: integer("debit").notNull().default(0),
    credit: integer("credit").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.entryId, t.lineNo] }),
    index("journal_lines_account").on(t.orgId, t.accountId),
    // Holds every column a fund's value needs, so adding it up never reads the lines themselves.
    index("journal_lines_pool_sums").on(t.orgId, t.poolId, t.accountId, t.investmentId, t.shareholderId, t.debit, t.credit, t.entryId),
    index("journal_lines_investment").on(t.orgId, t.investmentId),
    foreignKey({ columns: [t.orgId, t.entryId], foreignColumns: [journalEntries.orgId, journalEntries.id] }),
    foreignKey({ columns: [t.orgId, t.accountId], foreignColumns: [accounts.orgId, accounts.id] }),
    foreignKey({ columns: [t.orgId, t.poolId], foreignColumns: [pools.orgId, pools.id] }),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    wholeNumber("journal_lines_debit", "debit", ">= 0"),
    wholeNumber("journal_lines_credit", "credit", ">= 0"),
    check("journal_lines_one_side", sql`(debit > 0) <> (credit > 0)`),
  ],
);

/** Phase 6 adds the calculation columns. The holdings triggers already depend on the ones here. */
export const distributions = sqliteTable(
  "distributions",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    targetType: text("target_type", { enum: ["pool", "share_class"] }).notNull(),
    targetId: text("target_id").notNull(),
    recordDate: text("record_date").notNull(),
    declared: integer("declared").notNull(),
    payOn: text("pay_on").notNull().default(""),
    withholdingBp: integer("withholding_bp").notNull().default(0),
    status: text("status", { enum: ["draft", "pending", "approved", "rejected", "cancelled"] }).notNull().default("draft"),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("distributions_target").on(t.orgId, t.targetType, t.targetId, t.status),
    wholeNumber("distributions_declared", "declared", "> 0"),
  ],
);

export const poolUnitTransactions = sqliteTable(
  "pool_unit_transactions",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    poolId: text("pool_id").notNull(),
    shareholderId: text("shareholder_id").notNull(),
    deltaUnits: integer("delta_units").notNull(),
    kind: text("kind", { enum: ["issue", "redeem", "transfer", "adjust"] }).notNull(),
    effectiveDate: text("effective_date").notNull(),
    sourceId: text("source_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("pool_units_holder").on(t.orgId, t.poolId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.poolId], foreignColumns: [pools.orgId, pools.id] }),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    wholeNumber("pool_units_delta", "delta_units", "<> 0"),
  ],
);

export const shareClasses = sqliteTable(
  "share_classes",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    authorizedShares: integer("authorized_shares").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("share_classes_name").on(t.orgId, t.name),
    wholeNumber("share_classes_authorized", "authorized_shares", "> 0"),
  ],
);

export const shareTransactions = sqliteTable(
  "share_transactions",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    shareClassId: text("share_class_id").notNull(),
    shareholderId: text("shareholder_id").notNull(),
    deltaShares: integer("delta_shares").notNull(),
    kind: text("kind", { enum: ["issue", "transfer", "cancel"] }).notNull(),
    effectiveDate: text("effective_date").notNull(),
    // Both sides of a transfer have the same approval.
    approvalId: text("approval_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("shares_holder").on(t.orgId, t.shareClassId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.shareClassId], foreignColumns: [shareClasses.orgId, shareClasses.id] }),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    foreignKey({ columns: [t.orgId, t.approvalId], foreignColumns: [approvalRequests.orgId, approvalRequests.id] }),
    wholeNumber("shares_delta", "delta_shares", "<> 0"),
  ],
);

/** Saved in the same batch as the effect, so a command sent twice acts once. */
export const idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    orgId: orgId(),
    actorId: text("actor_id").notNull().references(() => users.id),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    responseJson: text("response_json").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.actorId, t.key] })],
);

export const investments = sqliteTable(
  "investments",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    poolId: text("pool_id").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    managerMembershipId: text("manager_membership_id"),
    startDate: text("start_date").notNull(),
    expectedEndDate: text("expected_end_date"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("investments_pool").on(t.orgId, t.poolId),
    foreignKey({ columns: [t.orgId, t.poolId], foreignColumns: [pools.orgId, pools.id] }),
    foreignKey({ columns: [t.orgId, t.managerMembershipId], foreignColumns: [memberships.orgId, memberships.id] }),
  ],
);

export const investmentValuations = sqliteTable(
  "investment_valuations",
  {
    orgId: text("org_id").notNull(),
    id: text("id").notNull(),
    investmentId: text("investment_id").notNull(),
    value: integer("value").notNull(),
    valuedOn: text("valued_on").notNull(),
    method: text("method").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("investment_valuations_latest").on(t.orgId, t.investmentId, t.valuedOn),
    foreignKey({ columns: [t.orgId, t.investmentId], foreignColumns: [investments.orgId, investments.id] }),
    wholeNumber("investment_valuations_value", "value", ">= 0"),
  ],
);

/** What a shareholder agreed to pay. The unpaid part is always calculated from contributions. */
export const commitments = sqliteTable(
  "commitments",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    poolId: text("pool_id").notNull(),
    shareholderId: text("shareholder_id").notNull(),
    amount: integer("amount").notNull(),
    dueDate: text("due_date").notNull(),
    approvalId: text("approval_id").notNull(),
    cancelledAt: integer("cancelled_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("commitments_pool").on(t.orgId, t.poolId),
    foreignKey({ columns: [t.orgId, t.poolId], foreignColumns: [pools.orgId, pools.id] }),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    wholeNumber("commitments_amount", "amount", "> 0"),
  ],
);

/** Written only once the money is verified. Until then it is an approval request. */
export const contributions = sqliteTable(
  "contributions",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    poolId: text("pool_id").notNull(),
    shareholderId: text("shareholder_id").notNull(),
    commitmentId: text("commitment_id"),
    amount: integer("amount").notNull(),
    receivedOn: text("received_on").notNull(),
    method: text("method").notNull(),
    reference: text("reference").notNull(),
    documentId: text("document_id"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    // The same bank reference is the same money.
    uniqueIndex("contributions_reference").on(t.orgId, t.method, sql`lower(${t.reference})`),
    index("contributions_pool").on(t.orgId, t.poolId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.poolId], foreignColumns: [pools.orgId, pools.id] }),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    foreignKey({ columns: [t.orgId, t.commitmentId], foreignColumns: [commitments.orgId, commitments.id] }),
    foreignKey({ columns: [t.orgId, t.documentId], foreignColumns: [documents.orgId, documents.id] }),
    wholeNumber("contributions_amount", "amount", "> 0"),
  ],
);

/** Money owed to a shareholder. `paid_on` and the rest are set once, when the payment is confirmed. */
export const payouts = sqliteTable(
  "payouts",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    kind: text("kind", { enum: ["withdrawal", "capital_return", "distribution"] }).notNull(),
    sourceId: text("source_id").notNull(),
    poolId: text("pool_id"),
    shareholderId: text("shareholder_id").notNull(),
    amount: integer("amount").notNull(),
    dueOn: text("due_on").notNull(),
    paidOn: text("paid_on"),
    method: text("method"),
    reference: text("reference"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("payouts_due").on(t.orgId, t.paidOn, t.dueOn),
    index("payouts_shareholder").on(t.orgId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.poolId], foreignColumns: [pools.orgId, pools.id] }),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    wholeNumber("payouts_amount", "amount", "> 0"),
  ],
);

export const distributionLines = sqliteTable(
  "distribution_lines",
  {
    orgId: text("org_id").notNull(),
    distributionId: text("distribution_id").notNull(),
    shareholderId: text("shareholder_id").notNull(),
    quantity: integer("quantity").notNull(),
    gross: integer("gross").notNull(),
    withholding: integer("withholding").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.distributionId, t.shareholderId] }),
    index("distribution_lines_shareholder").on(t.orgId, t.shareholderId),
    foreignKey({ columns: [t.orgId, t.distributionId], foreignColumns: [distributions.orgId, distributions.id] }),
    foreignKey({ columns: [t.orgId, t.shareholderId], foreignColumns: [shareholders.orgId, shareholders.id] }),
    wholeNumber("distribution_lines_gross", "gross", "> 0"),
    wholeNumber("distribution_lines_withholding", "withholding", ">= 0"),
  ],
);

export const bankStatementLines = sqliteTable(
  "bank_statement_lines",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    accountId: text("account_id").notNull(),
    postedOn: text("posted_on").notNull(),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    /** Importing the same statement twice adds nothing. */
    importHash: text("import_hash").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("bank_statement_lines_hash").on(t.orgId, t.accountId, t.importHash),
    foreignKey({ columns: [t.orgId, t.accountId], foreignColumns: [accounts.orgId, accounts.id] }),
    wholeNumber("bank_statement_lines_amount", "amount", "<> 0"),
  ],
);

export const reconciliations = sqliteTable(
  "reconciliations",
  {
    orgId: text("org_id").notNull(),
    statementLineId: text("statement_line_id").notNull(),
    entryId: text("entry_id").notNull(),
    lineNo: integer("line_no").notNull(),
    matchedBy: text("matched_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.statementLineId] }),
    uniqueIndex("reconciliations_ledger").on(t.orgId, t.entryId, t.lineNo),
    foreignKey({ columns: [t.orgId, t.statementLineId], foreignColumns: [bankStatementLines.orgId, bankStatementLines.id] }),
    foreignKey({ columns: [t.orgId, t.entryId, t.lineNo], foreignColumns: [journalLines.orgId, journalLines.entryId, journalLines.lineNo] }),
  ],
);

/** The member register of a club. Most people in it have no account. */
export const people = sqliteTable(
  "people",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    memberNo: text("member_no").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull().default(""),
    status: text("status", { enum: ["active", "paused", "left"] }).notNull().default("active"),
    joinedOn: text("joined_on").notNull(),
    leftOn: text("left_on"),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    bornOn: text("born_on"),
    contact: text("contact").notNull().default(""),
    noMessages: integer("no_messages", { mode: "boolean" }).notNull().default(false),
    membershipId: text("membership_id"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("people_member_no").on(t.orgId, sql`lower(${t.memberNo})`),
    uniqueIndex("people_membership").on(t.orgId, t.membershipId),
    index("people_name").on(t.orgId, t.name),
    foreignKey({ columns: [t.orgId, t.membershipId], foreignColumns: [memberships.orgId, memberships.id] }),
  ],
);

export const feePlans = sqliteTable(
  "fee_plans",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    amount: integer("amount").notNull(),
    period: text("period", { enum: ["once", "monthly", "quarterly", "yearly"] }).notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] }), uniqueIndex("fee_plans_name").on(t.orgId, t.name), wholeNumber("fee_plans_amount", "amount", "> 0")],
);

/** A fee one person owes. The amount is copied, so a later change of the plan does not change it. */
export const dues = sqliteTable(
  "dues",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    planId: text("plan_id").notNull(),
    personId: text("person_id").notNull(),
    periodStart: text("period_start").notNull(),
    dueOn: text("due_on").notNull(),
    amount: integer("amount").notNull(),
    /** Amount - paid - waived. Kept by triggers, which refuse any other value. */
    owed: integer("owed").notNull(),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    uniqueIndex("dues_once").on(t.orgId, t.planId, t.personId, t.periodStart),
    index("dues_person").on(t.orgId, t.personId, t.dueOn),
    index("dues_due").on(t.orgId, t.dueOn, t.id),
    index("dues_open").on(t.orgId, t.dueOn, t.id).where(sql`owed > 0`),
    foreignKey({ columns: [t.orgId, t.planId], foreignColumns: [feePlans.orgId, feePlans.id] }),
    foreignKey({ columns: [t.orgId, t.personId], foreignColumns: [people.orgId, people.id] }),
    wholeNumber("dues_amount", "amount", "> 0"),
    check("dues_owed", sql`owed BETWEEN 0 AND amount`),
  ],
);
export const dueWaivers = sqliteTable(
  "due_waivers",
  { orgId: orgId(), dueId: text("due_id").notNull(), amount: integer("amount").notNull(), requestId: text("request_id").notNull(), reason: text("reason").notNull(), createdAt: integer("created_at").notNull() },
  (t) => [
    primaryKey({ columns: [t.orgId, t.dueId] }),
    foreignKey({ columns: [t.orgId, t.dueId], foreignColumns: [dues.orgId, dues.id] }),
    wholeNumber("due_waivers_amount", "amount", "> 0"),
  ],
);

export const teams = sqliteTable(
  "teams",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    sport: text("sport").notNull().default(""),
    season: text("season").notNull().default(""),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] }), uniqueIndex("teams_name").on(t.orgId, t.name, t.season)],
);
export const teamPlayers = sqliteTable(
  "team_players",
  {
    orgId: orgId(),
    teamId: text("team_id").notNull(),
    personId: text("person_id").notNull(),
    position: text("position").notNull().default(""),
    shirtNo: integer("shirt_no"),
    captain: integer("captain", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.teamId, t.personId] }),
    index("team_players_person").on(t.orgId, t.personId),
    foreignKey({ columns: [t.orgId, t.teamId], foreignColumns: [teams.orgId, teams.id] }),
    foreignKey({ columns: [t.orgId, t.personId], foreignColumns: [people.orgId, people.id] }),
  ],
);

/** `match_json` holds the opponent of a match. The scores are empty until there is a result. */
export const events = sqliteTable(
  "events",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    title: text("title").notNull(),
    kind: text("kind", { enum: ["practice", "match", "meeting", "social", "other"] }).notNull(),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    location: text("location").notNull().default(""),
    description: text("description").notNull().default(""),
    teamId: text("team_id"),
    matchJson: text("match_json"),
    ourScore: integer("our_score"),
    theirScore: integer("their_score"),
    resultNote: text("result_note").notNull().default(""),
    cancelledAt: integer("cancelled_at"),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("events_time").on(t.orgId, t.startsAt),
    index("events_team").on(t.orgId, t.teamId, t.startsAt),
    foreignKey({ columns: [t.orgId, t.teamId], foreignColumns: [teams.orgId, teams.id] }),
    check("events_time_order", sql`ends_at > starts_at`),
    check("events_scores", sql`(our_score IS NULL) = (their_score IS NULL)`),
  ],
);
export const eventPeople = sqliteTable(
  "event_people",
  {
    orgId: orgId(),
    eventId: text("event_id").notNull(),
    personId: text("person_id").notNull(),
    reply: text("reply", { enum: ["yes", "no", "maybe"] }),
    attended: integer("attended", { mode: "boolean" }),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.eventId, t.personId] }),
    index("event_people_person").on(t.orgId, t.personId),
    foreignKey({ columns: [t.orgId, t.eventId], foreignColumns: [events.orgId, events.id] }),
    foreignKey({ columns: [t.orgId, t.personId], foreignColumns: [people.orgId, people.id] }),
  ],
);

export const committeePosts = sqliteTable(
  "committee_posts",
  { orgId: orgId(), id: text("id").notNull(), title: text("title").notNull(), personId: text("person_id").notNull(), startsOn: text("starts_on").notNull(), endsOn: text("ends_on"), createdAt: integer("created_at").notNull() },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    index("committee_posts_person").on(t.orgId, t.personId),
    foreignKey({ columns: [t.orgId, t.personId], foreignColumns: [people.orgId, people.id] }),
    check("committee_posts_dates", sql`ends_on IS NULL OR ends_on >= starts_on`),
  ],
);

/** Money a club received or spent outside its funds. Each row has one ledger entry, whose source is this row. */
export const clubMoney = sqliteTable(
  "club_money",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    kind: text("kind", { enum: ["fees", "income", "spending"] }).notNull(),
    accountId: text("account_id").notNull(),
    personId: text("person_id"),
    eventId: text("event_id"),
    amount: integer("amount").notNull(),
    date: text("date").notNull(),
    method: text("method").notNull(),
    reference: text("reference").notNull(),
    description: text("description").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.id] }),
    // Holds all that the yearly summary needs, so it reads no table rows.
    index("club_money_date").on(t.orgId, t.date, t.id, t.kind, t.amount),
    index("club_money_reference").on(t.orgId, t.method, sql`lower(${t.reference})`),
    index("club_money_event").on(t.orgId, t.eventId),
    foreignKey({ columns: [t.orgId, t.accountId], foreignColumns: [accounts.orgId, accounts.id] }),
    foreignKey({ columns: [t.orgId, t.personId], foreignColumns: [people.orgId, people.id] }),
    foreignKey({ columns: [t.orgId, t.eventId], foreignColumns: [events.orgId, events.id] }),
    wholeNumber("club_money_amount", "amount", "> 0"),
    check("club_money_person", sql`(kind = 'fees') = (person_id IS NOT NULL)`),
    check("club_money_kind", sql`kind IN ('fees', 'income', 'spending')`),
  ],
);
export const clubMoneyReversals = sqliteTable(
  "club_money_reversals",
  { orgId: orgId(), moneyId: text("money_id").notNull(), requestId: text("request_id").notNull(), date: text("date").notNull(), reason: text("reason").notNull(), createdAt: integer("created_at").notNull() },
  (t) => [
    primaryKey({ columns: [t.orgId, t.moneyId] }),
    index("club_money_reversals_date").on(t.orgId, t.date),
    foreignKey({ columns: [t.orgId, t.moneyId], foreignColumns: [clubMoney.orgId, clubMoney.id] }),
  ],
);
export const duePayments = sqliteTable(
  "due_payments",
  { orgId: orgId(), moneyId: text("money_id").notNull(), dueId: text("due_id").notNull(), amount: integer("amount").notNull() },
  (t) => [
    primaryKey({ columns: [t.orgId, t.moneyId, t.dueId] }),
    index("due_payments_due").on(t.orgId, t.dueId),
    foreignKey({ columns: [t.orgId, t.moneyId], foreignColumns: [clubMoney.orgId, clubMoney.id] }),
    foreignKey({ columns: [t.orgId, t.dueId], foreignColumns: [dues.orgId, dues.id] }),
    wholeNumber("due_payments_amount", "amount", "> 0"),
  ],
);

export const announcements = sqliteTable(
  "announcements",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] }), index("announcements_latest").on(t.orgId, t.createdAt)],
);

/** From platform administrators to everyone, or to one organization. */
export const platformAnnouncements = sqliteTable(
  "platform_announcements",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").references(() => organizations.id),
    title: text("title").notNull(),
    body: text("body").notNull(),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("platform_announcements_ends").on(t.endsAt), index("platform_announcements_latest").on(t.createdAt, t.id)],
);

/** What the daily check found. Names of problems and organization IDs only, never amounts. */
export const integrityChecks = sqliteTable("integrity_checks", {
  checkedAt: integer("checked_at").primaryKey(),
  problemsJson: text("problems_json").notNull(),
});

/** Notices about a person's own account, kept here only when the site cannot send email. */
export const accountNotices = sqliteTable(
  "account_notices",
  {
    /** The outbox message it came from, so a repeated message adds nothing. */
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id),
    title: text("title").notNull(),
    body: text("body").notNull(),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("account_notices_user").on(t.userId, t.createdAt)],
);

export const notifications = sqliteTable(
  "notifications",
  {
    /** The message it came from plus the user, so a repeated message adds nothing. */
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id),
    orgId: text("org_id").notNull().references(() => organizations.id),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    path: text("path").notNull(),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("notifications_user").on(t.userId, t.createdAt)],
);

/** Only what a user turned off. Everything else is sent by email too. */
export const notificationOptOuts = sqliteTable(
  "notification_opt_outs",
  { userId: text("user_id").notNull().references(() => users.id), kind: text("kind").notNull() },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);

/** An organization's own account at a company that sends email or SMS. The key is encrypted, and is never sent to a browser. */
export const messageServices = sqliteTable(
  "message_services",
  {
    orgId: orgId(),
    channel: text("channel", { enum: ["email", "sms"] }).notNull(),
    provider: text("provider").notNull(),
    sender: text("sender").notNull(),
    account: text("account").notNull(),
    secretCiphertext: text("secret_ciphertext").notNull(),
    keyHint: text("key_hint").notNull(),
    kindsJson: text("kinds_json").notNull(),
    dailyLimit: integer("daily_limit").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull(),
    register: integer("register", { mode: "boolean" }).notNull().default(false),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.channel] })],
);

/** One row for each message to one person. Its ID stops a repeated job from sending, and paying for, the same message twice. */
export const messageDeliveries = sqliteTable(
  "message_deliveries",
  {
    id: text("id").primaryKey(),
    orgId: orgId(),
    channel: text("channel", { enum: ["email", "sms"] }).notNull(),
    /** An account, or a person in the register without one. */
    userId: text("user_id").references(() => users.id),
    personId: text("person_id"),
    title: text("title").notNull(),
    status: text("status", { enum: ["sending", "sent", "retry", "failed", "skipped"] }).notNull(),
    error: text("error").notNull().default(""),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("message_deliveries_org").on(t.orgId, t.createdAt),
    foreignKey({ columns: [t.orgId, t.personId], foreignColumns: [people.orgId, people.id] }),
    check("message_deliveries_one", sql`(user_id IS NULL) <> (person_id IS NULL)`),
  ],
);

/** The number a person gave for SMS. Only they can see it. */
export const userPhones = sqliteTable("user_phones", { userId: text("user_id").primaryKey().references(() => users.id), phone: text("phone").notNull() });

/** For one organization, on behalf of the person who made it. What it may do is checked on every use: see authentication/credentials.ts. */
export const apiKeys = sqliteTable(
  "api_keys",
  {
    orgId: orgId(),
    id: text("id").notNull(),
    userId: text("user_id").notNull().references(() => users.id),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    /** The first characters, so a person can recognise the key. */
    prefix: text("prefix").notNull(),
    scope: text("scope", { enum: ["read", "draft"] }).notNull(),
    expiresAt: integer("expires_at").notNull(),
    lastUsedAt: integer("last_used_at"),
    /** The last refused use that was recorded. At most one a minute is, so a broken script cannot fill the audit log. */
    refusedAt: integer("refused_at"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.id] }), index("api_keys_latest").on(t.orgId, t.createdAt)],
);

/** One-time codes that hand a sign-in from the browser to the mobile app. They end with the browser's session. */
export const signInCodes = sqliteTable(
  "sign_in_codes",
  {
    codeHash: text("code_hash").primaryKey(),
    sessionId: text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("sign_in_codes_session").on(t.sessionId)],
);

// Property names in the next six tables are the ones Better Auth's OAuth provider expects. Lists and objects are JSON text.

/** AI apps that registered themselves. Being here gives an app nothing: a person must connect it first. */
export const oauthClients = sqliteTable("oauth_clients", {
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull().unique(),
  clientSecret: text("client_secret_ciphertext"),
  clientDiscoveryId: text("client_discovery_id"),
  disabled: integer("disabled", { mode: "boolean" }).default(false),
  skipConsent: integer("skip_consent", { mode: "boolean" }),
  enableEndSession: integer("enable_end_session", { mode: "boolean" }),
  subjectType: text("subject_type"),
  scopes: text("scopes"),
  clientCredentialsScopes: text("client_credentials_scopes"),
  userId: text("user_id").references(() => users.id),
  name: text("name"),
  uri: text("uri"),
  icon: text("icon"),
  contacts: text("contacts"),
  tos: text("tos"),
  policy: text("policy"),
  softwareId: text("software_id"),
  softwareVersion: text("software_version"),
  softwareStatement: text("software_statement"),
  redirectUris: text("redirect_uris").notNull(),
  postLogoutRedirectUris: text("post_logout_redirect_uris"),
  backchannelLogoutUri: text("backchannel_logout_uri"),
  backchannelLogoutSessionRequired: integer("backchannel_logout_session_required", { mode: "boolean" }),
  tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
  applicationType: text("application_type"),
  jwks: text("jwks"),
  jwksUri: text("jwks_uri"),
  grantTypes: text("grant_types"),
  responseTypes: text("response_types"),
  requirePKCE: integer("require_pkce", { mode: "boolean" }),
  dpopBoundAccessTokens: integer("dpop_bound_access_tokens", { mode: "boolean" }).default(false),
  referenceId: text("reference_id"),
  metadata: text("metadata"),
  createdAt: time("created_at"),
  updatedAt: time("updated_at"),
}, (t) => [index("oauth_clients_created").on(t.createdAt), index("oauth_clients_user").on(t.userId)]);

/** What a token may be used for. Only the MCP address is here. */
export const oauthResources = sqliteTable("oauth_resources", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes"),
  customClaims: text("custom_claims"),
  dpopBoundAccessTokensRequired: integer("dpop_bound_access_tokens_required", { mode: "boolean" }).default(false),
  disabled: integer("disabled", { mode: "boolean" }).default(false),
  policyVersion: integer("policy_version").default(1),
  metadata: text("metadata"),
  createdAt: time("created_at"),
  updatedAt: time("updated_at"),
});

export const oauthClientResources = sqliteTable(
  "oauth_client_resources",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().references(() => oauthClients.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id").notNull().references(() => oauthResources.identifier, { onDelete: "cascade" }),
    metadata: text("metadata"),
    createdAt: time("created_at"),
  },
  (t) => [uniqueIndex("oauth_client_resources_pair").on(t.clientId, t.resourceId)],
);

// Functions, because a column object that two tables share gives both the same index name.
const oauthGrant = () => ({
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.clientId, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** The organization. */
  referenceId: text("org_id").references(() => organizations.id),
  resources: text("resources"),
  requestedUserInfoClaims: text("requested_user_info_claims"),
  scopes: text("scopes").notNull(),
  createdAt: time("created_at").notNull(),
});

/** An app that a person connected to one organization. Deleting the row stops every token of it at once. */
export const oauthConsents = sqliteTable("oauth_consents", {
  ...oauthGrant(),
  updatedAt: time("updated_at").notNull(),
  lastUsedAt: integer("last_used_at"),
  refusedAt: integer("refused_at"),
}, (t) => [
  uniqueIndex("oauth_consents_one").on(t.clientId, t.userId, t.referenceId),
  index("oauth_consents_org").on(t.referenceId, t.createdAt),
  index("oauth_consents_user").on(t.userId),
]);

const oauthToken = () => ({
  ...oauthGrant(),
  token: text("token_hash").notNull().unique(),
  sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
  authorizationCodeId: text("authorization_code_hash"),
  confirmation: text("confirmation"),
  expiresAt: time("expires_at").notNull(),
  revoked: time("revoked_at"),
});

export const oauthRefreshTokens = sqliteTable("oauth_refresh_tokens", {
  ...oauthToken(),
  authTime: time("auth_time"),
  rotatedAt: time("rotated_at"),
  // Encrypted. Kept for a few seconds, so an app that lost the answer to a refresh can ask again.
  rotationReplayResponse: text("rotation_replay_ciphertext"),
  rotationReplayExpiresAt: time("rotation_replay_expires_at"),
}, (t) => [
  index("oauth_refresh_tokens_client").on(t.clientId, t.userId), index("oauth_refresh_tokens_user").on(t.userId), index("oauth_refresh_tokens_session").on(t.sessionId),
  index("oauth_refresh_tokens_code").on(t.authorizationCodeId),
]);

export const oauthAccessTokens = sqliteTable("oauth_access_tokens", {
  ...oauthToken(),
  refreshId: text("refresh_id").references(() => oauthRefreshTokens.id, { onDelete: "cascade" }),
}, (t) => [
  index("oauth_access_tokens_client").on(t.clientId, t.userId), index("oauth_access_tokens_user").on(t.userId), index("oauth_access_tokens_session").on(t.sessionId),
  index("oauth_access_tokens_code").on(t.authorizationCodeId), index("oauth_access_tokens_refresh").on(t.refreshId),
]);

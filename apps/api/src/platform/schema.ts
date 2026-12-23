import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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

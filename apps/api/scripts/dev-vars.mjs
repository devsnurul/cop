// Creates local-only secrets on first run. The file is ignored by Git.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

const file = new URL("../.dev.vars", import.meta.url);
if (!existsSync(file)) {
  const key = () => randomBytes(32).toString("base64");
  writeFileSync(file, `AUTH_SECRET="${key()}"\nTOTP_ENCRYPTION_KEYS='{"1":"${key()}"}'\n`);
  console.log("Created .dev.vars with new local secrets.");
}

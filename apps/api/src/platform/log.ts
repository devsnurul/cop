type Fields = Record<string, string | number | boolean | null>;

/** One JSON line per event. Never pass secrets, tokens or request bodies. */
export function log(level: "info" | "warn" | "error", event: string, fields: Fields = {}): void {
  console[level](JSON.stringify({ level, event, ...fields }));
}

export function errorFields(error: unknown): Fields {
  return error instanceof Error
    ? { error: error.message, stack: error.stack ?? null }
    : { error: String(error) };
}

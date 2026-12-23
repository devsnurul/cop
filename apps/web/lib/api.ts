import { healthResponseSchema, type HealthResponse } from "@cop/contracts";

/** A failed health check answers 503 with the same body, so both statuses are read. */
export async function fetchHealth(): Promise<HealthResponse["data"]> {
  const res = await fetch("/api/v1/health");
  if (res.status !== 200 && res.status !== 503) throw new Error(`API answered ${res.status}`);
  return healthResponseSchema.parse(await res.json()).data;
}

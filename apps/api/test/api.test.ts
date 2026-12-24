import { apiErrorSchema, healthResponseSchema } from "@cop/contracts";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { AppError } from "../src/platform/errors";
import { Client } from "./client";

const get = (path: string, init?: RequestInit, bindings: Partial<Env> = {}) =>
  createApp().request(path, init, { ...env, ...bindings });

describe("health", () => {
  it("reports ok when the database and storage respond", async () => {
    const res = await get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(healthResponseSchema.parse(await res.json()).data.status).toBe("ok");
  });

  it("returns 503 when the database is down", async () => {
    const DB = { prepare: () => { throw new Error("D1 down"); } } as unknown as D1Database;
    const res = await get("/api/v1/health", undefined, { DB });
    expect(res.status).toBe(503);
    const body = await res.text();
    expect(body).not.toContain("D1 down");
    expect(healthResponseSchema.parse(JSON.parse(body)).data.checks).toEqual({ database: "failed", storage: "ok" });
  });
});

describe("requests", () => {
  it("keeps a valid request ID and replaces a bad one", async () => {
    const id = async (sent: string) => (await get("/api/v1/health", { headers: { "X-Request-Id": sent } })).headers.get("X-Request-Id");
    expect(await id("abc-123")).toBe("abc-123");
    expect(await id("a".repeat(65))).not.toBe("a".repeat(65));
    expect(await id('x"},{"level":"fake')).not.toContain("fake");
  });

  it("returns the standard error for an unknown path", async () => {
    const res = await get("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe("NOT_FOUND");
  });

  it("hides the details of unexpected errors and shows expected ones", async () => {
    const app = createApp();
    app.get("/boom", () => { throw new Error("secret detail"); });
    app.get("/known", () => { throw new AppError(409, "PERIOD_CLOSED", "This period is closed."); });

    const boom = await app.request("/boom", undefined, env);
    expect(boom.status).toBe(500);
    expect(await boom.text()).not.toContain("secret");

    const known = await app.request("/known", undefined, env);
    expect(known.status).toBe(409);
    expect(apiErrorSchema.parse(await known.json()).error.code).toBe("PERIOD_CLOSED");
  });

  it("rejects an oversized body", async () => {
    const app = createApp();
    app.post("/echo", async (c) => c.json(await c.req.json()));
    const res = await app.request("/echo", { method: "POST", body: "x".repeat(1024 * 1024 + 1) }, env);
    expect(res.status).toBe(413);
  });

  it("sends security headers and publishes the API document", async () => {
    const res = await get("/api/v1/openapi.json");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const doc = await res.json<{ paths: Record<string, unknown> }>();
    expect(Object.keys(doc.paths)).toContain("/api/v1/health");
  });

  it("says truthfully in the API document who may call each operation", async () => {
    type Operation = { security: object[]; tags: string[]; parameters?: { name: string }[]; "x-api-key-scope"?: string; requestBody?: { content: Record<string, { example?: object }> } };
    const doc = await (await get("/api/v1/openapi.json")).json<{ paths: Record<string, Record<string, Operation>>; components: { securitySchemes: object } }>();
    expect(Object.keys(doc.components.securitySchemes)).toEqual(["cookie", "bearer"]);
    for (const [path, methods] of Object.entries(doc.paths)) {
      for (const [method, { security, tags }] of Object.entries(methods)) {
        const { status } = await new Client().call(method.toUpperCase(), path.replace("/api/v1", "").replaceAll(/\{\w+\}/g, "x"), method === "get" || method === "delete" ? undefined : {});
        expect([method, path, status === 401]).toEqual([method, path, security.length > 0]);
        expect([path, tags]).toEqual([path, [expect.any(String)]]);
      }
    }
    const contributions = doc.paths["/api/v1/organizations/{orgId}/contributions"];
    expect(contributions?.get).toMatchObject({ "x-api-key-scope": "read" });
    expect(contributions?.post).toMatchObject({ "x-api-key-scope": "draft", parameters: expect.arrayContaining([expect.objectContaining({ name: "Idempotency-Key" })]) as object[] });
    expect(contributions?.post?.requestBody?.content["application/json"]?.example).toMatchObject({ amount: "5000000" });
    expect(doc.paths["/api/v1/organizations/{orgId}/payouts/pay"]?.post).not.toHaveProperty("x-api-key-scope");
  });
});

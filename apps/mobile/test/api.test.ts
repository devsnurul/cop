import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApi, retry } from "../src/lib/api";

const ok = (data: unknown) => new Response(JSON.stringify({ data }));
const refuse = (status: number, code: string) => new Response(JSON.stringify({ error: { code, message: "No", fields: {} }, meta: { requestId: "r" } }), { status });
type Answer = Response | Error | (() => Response);

function setUp(answers: Answer[], confirm: () => Promise<void> = () => Promise.resolve()) {
  const sent: { url: string; method: string; headers: Record<string, string> }[] = [];
  const phone = { token: "first" as string | null, replaced: null as string | null, asked: vi.fn(confirm), refused: vi.fn() };
  let n = 0;
  const api = createApi({
    origin: "https://site.test",
    fetch: ((url: string, init: RequestInit) => {
      sent.push({ url, method: init.method!, headers: init.headers as Record<string, string> });
      const next = answers.shift();
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(typeof next === "function" ? next() : next);
    }) as typeof fetch,
    newKey: () => `key-${++n}`,
    getToken: () => phone.token,
    isReplaced: (old) => old === phone.replaced,
    onRefused: phone.refused,
    confirm: phone.asked,
  });
  return { api, sent, phone, keys: () => sent.map((s) => s.headers["Idempotency-Key"]) };
}
const id = z.object({ id: z.string() });
const lost = new TypeError("Network request failed");

describe("the API client", () => {
  it("sends the token, and no key for reading", async () => {
    const { api, sent } = setUp([ok({ id: "1" })]);
    expect(await api.call("GET", "/me", id)).toEqual({ id: "1" });
    expect(sent[0]).toMatchObject({ url: "https://site.test/api/v1/me", headers: { Authorization: "Bearer first" } });
    expect(sent[0]!.headers).not.toHaveProperty("Idempotency-Key");
  });

  it.each<[string, Answer]>([["a lost connection", lost], ["a server error", refuse(500, "INTERNAL")]])("uses the same key again after %s", async (_, problem) => {
    const { api, keys } = setUp([problem, ok({ id: "1" }), ok({ id: "2" })]);
    await expect(api.call("POST", "/pay", id, { amount: "100" })).rejects.toThrow();
    await api.call("POST", "/pay", id, { amount: "100" });
    await api.call("POST", "/pay", id, { amount: "100" });
    expect(keys()).toEqual(["key-1", "key-1", "key-2"]);
  });

  it("never sends one person's command as the next person, and does not sign anyone out for an old answer", async () => {
    for (const next of ["someone else", null]) {
      const { api, sent, phone } = setUp([() => ((phone.token = next), refuse(401, "UNAUTHENTICATED"))]);
      await expect(api.call("POST", "/decide", id, {})).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
      expect(sent).toHaveLength(1);
      expect(phone.refused).not.toHaveBeenCalled();
    }
  });

  it("uses a new key after a clear refusal, and for other content", async () => {
    const { api, keys } = setUp([refuse(422, "VALIDATION_FAILED"), lost, ok({ id: "1" })]);
    await expect(api.call("POST", "/pay", id, { amount: "1" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(api.call("POST", "/pay", id, { amount: "1" })).rejects.toMatchObject({ code: "UNREACHABLE" });
    await api.call("POST", "/pay", id, { amount: "2" });
    expect(new Set(keys()).size).toBe(3);
  });

  it("asks for a check, then sends the same command with the same key and the new token", async () => {
    const { api, sent, phone, keys } = setUp([refuse(403, "STEP_UP_REQUIRED"), ok({ id: "1" })], () => {
      phone.token = "second";
      return Promise.resolve();
    });
    expect(await api.call("POST", "/decide", id, {})).toEqual({ id: "1" });
    expect(phone.asked).toHaveBeenCalledExactlyOnceWith("STEP_UP_REQUIRED");
    expect(keys()).toEqual(["key-1", "key-1"]);
    expect(sent[1]!.headers.Authorization).toBe("Bearer second");
  });

  it("asks once when two requests need the check", async () => {
    const { api, phone } = setUp([refuse(403, "STEP_UP_REQUIRED"), refuse(403, "STEP_UP_REQUIRED"), ok({ id: "1" }), ok({ id: "2" })]);
    await Promise.all([api.call("POST", "/a", id, {}), api.call("POST", "/b", id, {})]);
    expect(phone.asked).toHaveBeenCalledTimes(1);
  });

  it("does not ask for ever, and sends nothing when the person stops", async () => {
    const twice = setUp([refuse(403, "STEP_UP_REQUIRED"), refuse(403, "STEP_UP_REQUIRED")]);
    await expect(twice.api.call("POST", "/a", id, {})).rejects.toMatchObject({ code: "STEP_UP_REQUIRED" });
    expect(twice.phone.asked).toHaveBeenCalledTimes(1);
    const stopped = setUp([refuse(403, "STEP_UP_REQUIRED")], () => Promise.reject(new Error("stopped")));
    await expect(stopped.api.call("POST", "/a", id, {})).rejects.toThrow("stopped");
    expect(stopped.sent).toHaveLength(1);
  });

  it("signs out when the token is refused, but not for a token that was just replaced", async () => {
    const ended = setUp([refuse(401, "UNAUTHENTICATED")]);
    await expect(ended.api.call("GET", "/me", id)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(ended.phone.refused).toHaveBeenCalledExactlyOnceWith("first");

    const replaced = setUp([() => {
      Object.assign(replaced.phone, { token: "second", replaced: "first" });
      return refuse(401, "UNAUTHENTICATED");
    }, ok({ id: "1" })]);
    expect(await replaced.api.call("GET", "/me", id)).toEqual({ id: "1" });
    expect(replaced.phone.refused).not.toHaveBeenCalled();
  });

  it("treats a page that is not the API's as no connection, and tries only that again", async () => {
    const wifi = setUp([new Response("<html>Hotel Wi-Fi</html>"), new Response("{}", { status: 502 })]);
    const failures = [await api(wifi), await api(wifi)];
    expect(failures.map((f) => f.code)).toEqual(["UNREACHABLE", "UNREACHABLE"]);
    expect(retry(0, failures[0]!)).toBe(true);
    const missing = await api(setUp([refuse(404, "NOT_FOUND")]));
    expect(retry(0, missing)).toBe(false);
  });
  const api = (s: ReturnType<typeof setUp>) => s.api.call("GET", "/x", id).then(() => { throw new Error("no failure"); }, (e: Error & { code: string }) => e);

  it("says that the app is too old for an answer it cannot read", async () => {
    await expect(setUp([ok({ id: 5 })]).api.call("GET", "/x", id)).rejects.toMatchObject({ code: "NOT_READABLE" });
  });

  it("asks for the next page with the cursor", async () => {
    const { api, sent } = setUp([new Response(JSON.stringify({ data: [{ id: "1" }], meta: { requestId: "r", nextCursor: null } }))]);
    await api.page("/list?q=a", id, "a/b=");
    expect(sent[0]!.url).toContain("/list?q=a&cursor=a%2Fb%3D");
  });
});

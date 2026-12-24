import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { readAnswer, REDIRECT, signIn, signInAddress, toBase64url, type Phone } from "../src/lib/sign-in";

const phone = (browse: Phone["browse"]): Phone => {
  let n = 0;
  return {
    origin: "https://site.test",
    random: () => `random-${++n}`,
    challenge: (verifier) => Promise.resolve(toBase64url(createHash("sha256").update(verifier).digest("base64"))),
    browse,
    userAgent: "Test phone",
  };
};
const back = (url: string, change: Record<string, string> = {}) =>
  `${REDIRECT}?${new URLSearchParams({ code: "one-time", state: new URL(url).searchParams.get("state")!, ...change }).toString()}`;

describe("signing in with the browser", () => {
  it("sends only the challenge out, and proves it with the verifier", async () => {
    const direct = vi.fn().mockResolvedValue({ token: "secret" });
    let opened = "";
    const token = await signIn({ direct }, phone((url) => {
      opened = url;
      return Promise.resolve(back(url));
    }));
    expect(token).toBe("secret");
    const query = new URL(opened).searchParams;
    expect(query.get("redirectUri")).toBe("space.jointventure.app://signed-in");
    expect(query.get("codeChallenge")).toBe(createHash("sha256").update("random-1").digest("base64url"));
    expect(query.has("recent")).toBe(false);
    expect(opened).not.toContain("random-1");
    expect(direct.mock.calls[0]?.at(-1)).toEqual({ code: "one-time", codeVerifier: "random-1", redirectUri: REDIRECT });
  });

  it("does nothing when the person closes the browser", async () => {
    const direct = vi.fn();
    expect(await signIn({ direct }, phone(() => Promise.resolve(null)))).toBeNull();
    expect(direct).not.toHaveBeenCalled();
  });

  it("never uses a code that came with another state", async () => {
    const direct = vi.fn();
    await expect(signIn({ direct }, phone((url) => Promise.resolve(back(url, { state: "theirs" }))))).rejects.toMatchObject({ code: "SIGN_IN_FAILED" });
    expect(direct).not.toHaveBeenCalled();
  });

  it.each([
    ["another address", "space.jointventure.app://other?code=a&state=s"],
    ["another app", "evil.app://signed-in?code=a&state=s"],
    ["no code", `${REDIRECT}?state=s`],
    ["no state", `${REDIRECT}?code=a`],
    ["two codes", `${REDIRECT}?code=a&code=b&state=s`],
    ["text that cannot be read", `${REDIRECT}?code=%E0%A4%A&state=s`],
  ])("refuses %s", (_, address) => expect(() => readAnswer(address, "s")).toThrow());

  it("accepts the address the way a phone may change it", () => expect(readAnswer("space.jointventure.app://signed-in/?code=a%2Bb&state=s#", "s")).toBe("a+b"));
  it("asks for a fresh check only when it needs one", () => expect(signInAddress("https://site.test", "c", "s", true)).toContain("&recent=1"));
});

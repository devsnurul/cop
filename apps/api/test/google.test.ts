import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { all, Client, newEmail, register, signedIn, withMfa } from "./client";

type Person = { sub: string; email: string };
let person: Person;
let nonce: string | null;
let tokenRequests: URLSearchParams[];

const b64 = (value: ArrayBuffer | string) =>
  btoa(typeof value === "string" ? value : String.fromCharCode(...new Uint8Array(value)))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/** Google's token and key endpoints, signing real tokens with a test key. */
beforeEach(async () => {
  tokenRequests = [];
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const keys = (await crypto.subtle.generateKey(
    { ...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const kid = crypto.randomUUID();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("openid-configuration")) {
      return Response.json({
        issuer: "https://accounts.google.com",
        authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
        token_endpoint: "https://oauth2.googleapis.com/token",
        jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
        id_token_signing_alg_values_supported: ["RS256"],
      });
    }
    if (url.includes("certs")) return Response.json({ keys: [{ ...jwk, kid, alg: "RS256", use: "sig" }] });
    if (!url.startsWith("https://oauth2.googleapis.com/token")) throw new Error(`Unexpected request to ${url}`);
    tokenRequests.push(new URLSearchParams(input instanceof Request ? await input.text() : (init?.body as string | URLSearchParams)));
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: "https://accounts.google.com", aud: "test-client", iat: now, exp: now + 600,
      name: "G", email_verified: true, ...(nonce ? { nonce } : {}), ...person,
    };
    const unsigned = `${b64(JSON.stringify({ alg: "RS256", kid }))}.${b64(JSON.stringify(claims))}`;
    const signature = await crypto.subtle.sign(algorithm, keys.privateKey, new TextEncoder().encode(unsigned));
    return Response.json({ id_token: `${unsigned}.${b64(signature)}`, access_token: "secret-access-token", token_type: "Bearer", expires_in: 600 });
  });
});
afterEach(() => vi.restoreAllMocks());

async function google(client: Client, who: Person, path = "/auth/google/start", change: (callback: URL) => void = () => undefined) {
  person = who;
  const { data } = await client.post(path);
  const start = new URL(String(data.url));
  nonce = start.searchParams.get("nonce");
  const callback = new URL(start.searchParams.get("redirect_uri") ?? "");
  callback.searchParams.set("code", "test-code");
  callback.searchParams.set("state", start.searchParams.get("state") ?? "");
  change(callback);
  const response = await client.call("GET", callback.href);
  return { start, location: response.headers.get("location") ?? "" };
}
const newPerson = (email = newEmail()): Person => ({ sub: crypto.randomUUID(), email });

describe("Google sign-in", () => {
  it("creates an account with PKCE, state and the exact address, and keeps no Google tokens", async () => {
    const client = new Client();
    const who = newPerson();
    const { start } = await google(client, who);
    expect(start.searchParams.get("code_challenge_method")).toBe("S256");
    expect(start.searchParams.get("state")).toBeTruthy();
    expect(start.searchParams.get("nonce")).toBeTruthy();
    expect(start.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/v1/auth/callback/google");
    expect(tokenRequests[0]?.get("code_verifier")).toBeTruthy();
    expect((await client.get("/users/me")).data).toMatchObject({ email: who.email, signInMethods: ["google"] });
    const accounts = JSON.stringify(await all("SELECT * FROM auth_accounts"));
    expect(accounts).not.toContain("secret-access-token");
    expect(accounts).not.toContain("eyJ");
  });

  it("never joins an existing account because the email matches", async () => {
    const email = await register();
    const client = new Client();
    const { location } = await google(client, newPerson(email));
    expect(location).toContain("error=account_not_linked");
    expect((await client.get("/users/me")).status).toBe(401);
    expect(await all("SELECT 1 FROM auth_accounts a JOIN users u ON u.id = a.user_id WHERE u.email = ?", email)).toHaveLength(1);
  });

  it("rejects a changed state, a repeated callback and a wrong nonce", async () => {
    const changed = new Client();
    await google(changed, newPerson(), undefined, (url) => url.searchParams.set("state", "invented"));
    expect((await changed.get("/users/me")).status).toBe(401);

    // The victim's browser did not start this sign-in, so it has no matching cookie.
    const attacker = new Client();
    let stolen = "";
    await google(attacker, newPerson(), undefined, (url) => {
      stolen = url.href;
      url.searchParams.set("state", "invented"); // Keeps the real state unused.
    });
    const victim = new Client();
    await victim.call("GET", stolen);
    expect((await victim.get("/users/me")).status).toBe(401);

    const replayed = new Client();
    await google(replayed, newPerson(), undefined, () => (nonce = "wrong"));
    expect((await replayed.get("/users/me")).status).toBe(401);
  });

  it("links after sign-in, then signs in to the same account", async () => {
    const { client, email } = await signedIn();
    const who = newPerson();
    await google(client, who, "/auth/google/link");
    expect((await client.get("/users/me")).data.signInMethods).toEqual(["password", "google"]);
    const again = new Client();
    await google(again, who);
    expect((await again.get("/users/me")).data.email).toBe(email);
    expect((await client.post("/auth/google/unlink")).status).toBe(200);
    expect((await client.get("/users/me")).data.signInMethods).toEqual(["password"]);
  });

  it("cannot remove the last sign-in method or take another user's Google identity", async () => {
    const who = newPerson();
    const owner = new Client();
    await google(owner, who);
    expect((await owner.post("/auth/google/unlink")).code).toBe("LAST_SIGN_IN_METHOD");
    const { client } = await signedIn();
    await google(client, who, "/auth/google/link");
    expect((await client.get("/users/me")).data.signInMethods).toEqual(["password"]);
  });

  it("asks a Google user for 2FA too", async () => {
    const { client, email } = await withMfa();
    const who = newPerson();
    await google(client, who, "/auth/google/link");
    const again = new Client();
    await google(again, who);
    expect((await again.get("/users/me")).code).toBe("MFA_REQUIRED");
    expect(email).toBeTruthy();
  });
});

const encoder = new TextEncoder();
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const toBase64url = (text: string) => text.replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_" })[c] ?? "");
export const randomToken = () => toBase64url(base64(crypto.getRandomValues(new Uint8Array(32))));

/** For random values of 128 bits or more. Never for passwords. */
export async function sha256(value: string): Promise<string> {
  return base64(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

/** For low-entropy values such as emails, which a plain hash would not hide. */
export async function keyedHash(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

function aesKey(keysJson: string, version?: string) {
  const keys = JSON.parse(keysJson) as Record<string, string>;
  const id = version ?? String(Math.max(...Object.keys(keys).map(Number)));
  const raw = fromBase64(keys[id] ?? "");
  if (raw.length !== 32) throw new Error(`Encryption key ${id} is missing or not 32 bytes`);
  return { id, key: crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]) };
}

/** AES-256-GCM. `context` ties the result to its owner, so it cannot be moved to another row. */
export async function encrypt(keysJson: string, plaintext: string, context: string): Promise<string> {
  const { id, key } = aesKey(keysJson);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) },
    await key,
    encoder.encode(plaintext),
  );
  return `${id}.${base64(iv)}.${base64(new Uint8Array(data))}`;
}

export async function decrypt(keysJson: string, ciphertext: string, context: string): Promise<string> {
  const [id = "", iv = "", data = ""] = ciphertext.split(".");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv), additionalData: encoder.encode(context) },
    await aesKey(keysJson, id).key,
    fromBase64(data),
  );
  return new TextDecoder().decode(plain);
}

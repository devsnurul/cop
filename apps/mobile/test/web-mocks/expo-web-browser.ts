// Only for the web build, which exists for tests and screenshots. A phone opens its own browser.
type Harness = { signIn?: (url: string, redirect: string) => Promise<string | null>; opened?: string[] };
const harness = globalThis as Harness;

export async function openAuthSessionAsync(url: string, redirect: string) {
  const answer = (await harness.signIn?.(url, redirect)) ?? null;
  return answer === null ? { type: "cancel" as const } : { type: "success" as const, url: answer };
}
export function openBrowserAsync(url: string) {
  (harness.opened ??= []).push(url);
  return Promise.resolve({ type: "opened" as const });
}

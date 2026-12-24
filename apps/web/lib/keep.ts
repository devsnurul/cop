/*
 * What this tab remembers while someone signs in, or confirms with Google that it is them. Both leave the site.
 */

// The browser may block storage. Then people only have to find their page, or type, again.
const read = (key: string) => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Nothing to keep.
  }
};

const PAGE = "return-to";
export const keepPage = (path: string) => write(PAGE, path);
export const forgetPage = () => write(PAGE, null);
/** Where to go after signing in. */
export const pageToOpen = () => read(PAGE) ?? "/organizations";

const INVITATION = "invitation";
export const keepInvitation = (token: string | null) => write(INVITATION, token);
export const keptInvitation = () => read(INVITATION);

/** What someone typed. Never passwords, codes or identity numbers: SimpleForm leaves those out. */
export type Draft = { panel: string | null; form: string; values: Record<string, unknown> };
type Confirming = { page: string; at: number; draft: Draft | null };
const CONFIRMING = "confirming";
const MAX_AGE = 15 * 60_000;

/** This page, without what Google's answer added to the address. */
export function currentPage() {
  const query = new URLSearchParams(window.location.search);
  for (const name of ["error", "error_description"]) query.delete(name);
  return window.location.pathname + (query.size > 0 ? `?${query.toString()}` : "");
}

let submitting: Draft | null = null;
/** The form that is being sent now, so its text can be kept if Google has to be asked. */
export const setSubmitting = (draft: Draft | null) => void (submitting = draft);
export const getSubmitting = () => submitting;

export const keepWhileConfirming = (draft: Draft | null) => write(CONFIRMING, JSON.stringify({ page: currentPage(), at: Date.now(), draft } satisfies Confirming));

let back: Confirming | null | undefined;
/** Set after the person came back to this page from Google. Read once from storage, so it is not used twice. */
export function returned(): Confirming | null {
  if (back === undefined) {
    const text = read(CONFIRMING);
    write(CONFIRMING, null);
    back = text ? (JSON.parse(text) as Confirming) : null; // Only this file writes it.
    if (back && (Date.now() - back.at > MAX_AGE || back.page !== currentPage())) back = null;
  }
  return back;
}

/** False when another button on the page opens a panel of the same name, so it isn't clear which one to open again. */
export const isOnlyPanel = (panel: string | null) => panel === null || document.querySelectorAll(`[data-opens="${CSS.escape(panel)}"]`).length === 1;
export const forgetDraft = () => {
  if (back) back = { ...back, draft: null };
};

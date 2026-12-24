import { useSyncExternalStore } from "react";

type InstallEvent = Event & { prompt: () => Promise<unknown> };
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const changed = (next: InstallEvent | null) => {
  offer = next;
  for (const listener of listeners) listener();
};

if (typeof window !== "undefined") {
  // Chrome, Edge and Samsung Internet offer this once. The offer is kept for the button in the account menu.
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    changed(event as InstallEvent);
  });
  addEventListener("appinstalled", () => changed(null));
  if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
    // The site works the same without it, so a failure is not shown.
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Whether this browser offers to install the site now. Every other way is explained on /install. */
export const useCanInstall = () => useSyncExternalStore(subscribe, () => offer !== null, () => false);
export async function install() {
  const kept = offer;
  changed(null); // One offer can be used once.
  await kept?.prompt();
}

const subscribeOnline = (listener: () => void) => {
  addEventListener("online", listener);
  addEventListener("offline", listener);
  return () => {
    removeEventListener("online", listener);
    removeEventListener("offline", listener);
  };
};
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

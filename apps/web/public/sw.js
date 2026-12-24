// Lets the app open without a connection, with a page that says so. It keeps only that page and its styles.
// Nothing from the API is ever stored here, because a group's records must not stay on a shared phone.
const CACHE = "offline-1";
const PAGE = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch(PAGE, { cache: "reload" });
    if (!page.ok) throw new Error("The offline page did not load.");
    const files = [...(await page.clone().text()).matchAll(/"(\/_next\/static\/[^"]+\.(?:css|woff2))"/g)].map((m) => m[1]);
    await cache.addAll([...new Set(files)]);
    await cache.put(PAGE, page);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.registration.navigationPreload?.enable();
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin || pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    // Always the newest page when there is a connection.
    event.respondWith((async () => {
      try {
        return (await event.preloadResponse) ?? (await fetch(request));
      } catch {
        return (await caches.match(PAGE)) ?? Response.error();
      }
    })());
  } else if (/^\/_next\/static\/.+\.(css|woff2)$/.test(pathname)) {
    // Only the styles of the offline page are kept. Their names change with their content, so a kept one is never old.
    event.respondWith(caches.match(request).then((kept) => kept ?? fetch(request)));
  }
});

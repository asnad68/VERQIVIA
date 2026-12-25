/* VERQIVIA PWA service worker.
 * Regular page navigations and verification data are network-only. The sole
 * cached HTML item is a dedicated offline notice; regular pages, JSON records,
 * and API responses are deliberately excluded from caching.
 */
"use strict";

const CACHE_PREFIX = "verqivia-pwa-";
const CACHE_NAME = CACHE_PREFIX + "v1";
const APP_BASE = new URL(self.registration.scope);
const OFFLINE_URL = new URL("offline.html", APP_BASE).href;
const STATIC_ASSET_PATTERN = /\.(?:css|js|mjs|svg|png|ico|webmanifest|woff2?)$/i;
const PRECACHE_URLS = [
  OFFLINE_URL,
  new URL("assets/styles.css", APP_BASE).href,
  new URL("assets/pwa.css", APP_BASE).href,
  new URL("assets/verqivia-icon.svg", APP_BASE).href,
  new URL("assets/verqivia-icon-192.png", APP_BASE).href,
  new URL("assets/verqivia-icon-512.png", APP_BASE).href,
  new URL("manifest.webmanifest", APP_BASE).href
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.add(OFFLINE_URL);
    await Promise.all(PRECACHE_URLS.filter((url) => url !== OFFLINE_URL).map(async (url) => {
      try {
        await cache.add(url);
      } catch (_) {
        // A missing optional asset must not prevent the offline notice from working.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const basePath = APP_BASE.pathname;
  if (!url.pathname.startsWith(basePath)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        // Always bypass the HTTP cache for page navigations and verification pages.
        return await fetch(request, { cache: "no-store" });
      } catch (_) {
        const cache = await caches.open(CACHE_NAME);
        const offline = await cache.match(OFFLINE_URL);
        if (offline) return offline;
        return new Response("VERQIVIA is offline. Reconnect and reload before checking a verification status.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
        });
      }
    })());
    return;
  }

  const relativePath = url.pathname.slice(basePath.length);
  if (!STATIC_ASSET_PATTERN.test(relativePath)) return;
  if (relativePath.startsWith("api/") || relativePath.includes("/api/")) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        try {
          await cache.put(request, response.clone());
        } catch (_) {
          // A cache write failure must not break normal online operation.
        }
      }
      return response;
    } catch (_) {
      const cached = await cache.match(request);
      if (cached) return cached;
      return new Response("This static file is not available offline.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
  })());
});

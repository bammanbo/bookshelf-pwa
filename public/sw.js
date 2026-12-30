/* 우리집 책장 PWA service worker
 * - App shell: pre-cached on install (works offline after the first visit)
 * - Pages & /api/: network-first, falling back to the cached copy when offline
 * - Static same-origin assets (icons, vendor library): cache-first
 * Bump VERSION whenever the shell files change so old caches are replaced.
 *
 * NOTE: Service workers only exist on http(s). The Capacitor iOS shell loads the app
 * from capacitor://localhost (or file:), so index.html does not register this file
 * there and the guard below keeps the worker inert if it is ever requested.
 */
const SW_SUPPORTED = self.location.protocol === "http:" || self.location.protocol === "https:";

if (SW_SUPPORTED) {
  const VERSION = "v1.1.0";
  const SHELL_CACHE = `bookshelf-shell-${VERSION}`;
  const RUNTIME_CACHE = `bookshelf-runtime-${VERSION}`;

  const SHELL_ASSETS = [
    "./",
    "./manifest.json",
    "./icons/icon-192.png",
    "./icons/icon-512.png",
    "./icons/icon-maskable-512.png",
    "./icons/apple-touch-icon.png",
    "./icons/favicon-64.png",
    "./vendor/html5-qrcode.min.js"
  ];

  self.addEventListener("install", (event) => {
    event.waitUntil(
      caches
        .open(SHELL_CACHE)
        .then((cache) => cache.addAll(SHELL_ASSETS.map((url) => new Request(url, { cache: "reload" }))))
        .then(() => self.skipWaiting())
    );
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith("bookshelf-") && key !== SHELL_CACHE && key !== RUNTIME_CACHE)
              .map((key) => caches.delete(key))
          )
        )
        .then(() => self.clients.claim())
    );
  });

  async function networkFirstPage(request) {
    const cache = await caches.open(RUNTIME_CACHE);
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch (err) {
      const cached = (await cache.match(request)) || (await caches.match("./")) || (await caches.match("./index.html"));
      if (cached) return cached;
      return new Response("오프라인 상태예요. 한 번 이상 접속한 뒤에는 앱이 오프라인에서도 열려요.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
  }

  async function networkFirstApi(request) {
    const cache = await caches.open(RUNTIME_CACHE);
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch (err) {
      const cached = await cache.match(request);
      if (cached) return cached;
      return new Response(
        JSON.stringify({ ok: false, error: "오프라인 상태예요. 인터넷에 연결된 뒤 다시 시도해 주세요." }),
        { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } }
      );
    }
  }

  async function cacheFirst(request) {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  }

  self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;

    const url = new URL(request.url);
    // Cross-origin requests (cover images on Kakao/Open Library CDNs) pass straight through.
    if (url.origin !== self.location.origin) return;

    if (url.pathname.includes("/api/")) {
      event.respondWith(networkFirstApi(request));
      return;
    }

    if (request.mode === "navigate") {
      event.respondWith(networkFirstPage(request));
      return;
    }

    event.respondWith(cacheFirst(request));
  });
}

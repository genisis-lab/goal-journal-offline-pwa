const CACHE_NAME = "goal-journal-v4";
const APP_SHELL = ["/", "/manifest.webmanifest", "/pwa-icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data?.type === "CLEAR_APP_CACHE") {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))));
  }
  if (event.data?.type === "SHOW_NOTIFICATION") {
    const { title, body, tag } = event.data.notification ?? {};
    if (title) {
      event.waitUntil(
        self.registration.showNotification(title, {
          body,
          tag,
          renotify: true,
          icon: "/pwa-icon.svg",
          badge: "/pwa-icon.svg",
        }),
      );
    }
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("/");
      return undefined;
    }),
  );
});

self.addEventListener("push", (event) => {
  const fallback = {
    title: "Goal Journal reminder",
    body: "You have a reminder due.",
    tag: "goal-journal-background-reminder",
  };
  let notification = fallback;

  if (event.data) {
    try {
      notification = { ...fallback, ...event.data.json() };
    } catch {
      notification = { ...fallback, body: event.data.text() || fallback.body };
    }
  }

  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.body,
      tag: notification.tag,
      renotify: true,
      icon: "/pwa-icon.svg",
      badge: "/pwa-icon.svg",
    }),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const request = event.request;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("/", clone));
          return response;
        })
        .catch(() => caches.match("/") || caches.match("/index.html")),
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (!response || response.status !== 200 || !request.url.startsWith(self.location.origin)) return response;
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        return response;
      })
      .catch(() => {
        return caches.match(request)
          .then((cached) => cached || caches.match("/"));
      }),
  );
});

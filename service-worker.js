self.addEventListener("install", () => {
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

// Keep page requests online while allowing supported browsers to offer app installation.
self.addEventListener("fetch", () => {});

// Minimal service worker: lets the app be installed; network always wins so data is never stale.
self.addEventListener("install", () => self.skipWaiting()); // activate immediately
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim())); // control open pages
self.addEventListener("fetch", () => {}); // no caching, pass through to the network

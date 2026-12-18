// App service worker: lets /app be installed, shows walkie-talkie "X is talking" notifications and opens the app when one is tapped.
// No caching, no fetch handling — the app works exactly as without it.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.includes("/app") || c.url.includes("/admin"));
    return open ? open.focus() : self.clients.openWindow("/app#radio");
  }));
});

// Vouchbook service worker: shows push notifications and opens the page they point to.
self.addEventListener("push", (event) => {
  let note = { title: "Vouchbook", body: "", url: "/", tag: undefined };
  try {
    note = { ...note, ...event.data.json() };
  } catch {}
  event.waitUntil(
    self.registration.showNotification(note.title, { body: note.body, tag: note.tag, icon: "/icon-192.png", badge: "/icon-192.png", data: { url: note.url } }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => w.url.startsWith(self.location.origin));
      return open ? open.navigate(url).then((w) => w?.focus()) : self.clients.openWindow(url);
    }),
  );
});

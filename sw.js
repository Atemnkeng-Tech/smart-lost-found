self.addEventListener("push", e => {
  const data = e.data.json();
  e.waitUntil(self.registration.showNotification(data.title, { body: data.body }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.openWindow("/#dashboard"));
});
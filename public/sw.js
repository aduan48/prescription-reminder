self.addEventListener("push", event => event.waitUntil((async () => {
  for (const old of await self.registration.getNotifications()) old.close();
  await self.registration.showNotification("Medication due 该用药了", {
    body: "Tap and take a photo to stop this. 点击拍照即可停止提醒。", icon: "/icon.png", requireInteraction: true,
  });
})()));
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await clients.matchAll({ type: "window" });
    if (!open) return clients.openWindow("/");
    await open.focus();
    open.postMessage("refresh");
  })());
});

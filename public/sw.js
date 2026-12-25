self.addEventListener("push", event => event.waitUntil((async () => {
  for (const old of await self.registration.getNotifications()) old.close();
  await self.registration.showNotification("Medication due 该用药了", {
    body: "Tap to see what is next. Only the photo stops this. 点击查看，拍照后才会停止提醒。", icon: "/icon.png", requireInteraction: true, silent: false, vibrate: [500, 200, 500, 200, 1000],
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

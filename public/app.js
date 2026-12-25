const $ = s => document.querySelector(s);
const cam = $("#cam"), msg = $("#msg"), dialog = $("dialog"), notify = $("#notify");
let target, busy = false;

async function send(path, body) {
  const res = await fetch(path, { method: "POST", body });
  if (!res.ok) throw Error(await res.text());
}

// Photos never leave this device: they live in the browser's own database.
async function photos(mode, run) {
  const db = await new Promise((ok, fail) => {
    const open = indexedDB.open("photos", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("photos");
    open.onsuccess = () => ok(open.result);
    open.onerror = () => fail(open.error);
  });
  try {
    return await new Promise((ok, fail) => {
      const tx = db.transaction("photos", mode), req = run(tx.objectStore("photos"));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  } finally { db.close(); }
}

document.querySelectorAll("[data-doses]").forEach(b => b.onclick = () => {
  target = b.dataset.doses; busy = true; cam.value = ""; cam.click();
});
cam.oncancel = () => busy = false;
cam.onchange = async () => {
  msg.textContent = "Saving…";
  try {
    const img = await createImageBitmap(cam.files[0]);
    const c = document.createElement("canvas"), k = Math.min(1, 1000 / Math.max(img.width, img.height));
    c.width = img.width * k; c.height = img.height * k;
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const photo = await (await new Promise(r => c.toBlob(r, "image/jpeg", .8))).arrayBuffer();
    await photos("readwrite", s => target.split(",").map(dose => s.put(photo, dose))[0]);
    await send("/take", target);
    location.reload();
  } catch (e) { msg.textContent = "Not saved: " + e.message; busy = false; }
};

document.querySelectorAll("[data-photo]").forEach(b => b.onclick = async () => {
  const photo = await photos("readonly", s => s.get(b.dataset.photo));
  if (!photo) { msg.textContent = "That photo is on the device that took it."; return; }
  $("dialog img").src = URL.createObjectURL(new Blob([photo], { type: "image/jpeg" }));
  dialog.showModal();
});
dialog.onclose = () => URL.revokeObjectURL($("dialog img").src);

async function setUpNotifications() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.onmessage = () => { if (!busy) location.reload(); };
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  if (!reg.pushManager) {
    msg.textContent = "For notifications on iPhone, open this from its Home Screen icon.";
    return;
  }
  const sub = await reg.pushManager.getSubscription();
  if (sub && Notification.permission === "granted") return send("/subscribe", sub.endpoint);
  notify.hidden = false;
  notify.onclick = async () => {
    try {
      const made = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: document.body.dataset.key });
      await send("/subscribe", made.endpoint);
      notify.hidden = true;
      await reg.showNotification("Medication reminders are on", { icon: "/icon.png" });
    } catch (e) { msg.textContent = "Notifications are off: " + e.message; }
  };
}
setUpNotifications().catch(e => msg.textContent = "Notifications problem: " + e.message);
navigator.storage?.persist?.();

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
if (tz !== document.body.dataset.tz)
  send("/timezone", tz).then(() => location.reload(), e => msg.textContent = "Time zone not saved: " + e.message);

setInterval(() => {
  if (!busy && !dialog.open && !$("[name=name]").value && document.activeElement.tagName !== "INPUT") location.reload();
}, 30000);

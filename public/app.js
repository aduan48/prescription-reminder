const $ = s => document.querySelector(s);
const cam = $("#cam"), msg = $("#msg"), dialog = $("dialog"), notify = $("#notify");
const T = document.documentElement.lang === "zh-CN" ? {
  saving: "正在保存…", notSaved: "未保存：", noPhoto: "照片在拍摄它的设备上。", icon: "要在 iPhone 上接收通知，请从主屏幕图标打开。",
  on: "用药提醒已开启", off: "通知未开启：",
} : {
  saving: "Saving…", notSaved: "Not saved: ", noPhoto: "That photo is on the device that took it.",
  icon: "For notifications on iPhone, open this from its Home Screen icon.",
  on: "Medication reminders are on", off: "Notifications are off: ",
};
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
  msg.textContent = T.saving;
  try {
    const img = await createImageBitmap(cam.files[0]);
    const c = document.createElement("canvas"), k = Math.min(1, 1000 / Math.max(img.width, img.height));
    c.width = img.width * k; c.height = img.height * k;
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const photo = await (await new Promise(r => c.toBlob(r, "image/jpeg", .8))).arrayBuffer();
    await photos("readwrite", s => target.split(",").map(dose => s.put(photo, dose))[0]);
    await send("/take", target);
    location.reload();
  } catch (e) { msg.textContent = T.notSaved + e.message; busy = false; }
};

document.querySelectorAll("[data-photo]").forEach(b => b.onclick = async () => {
  const photo = await photos("readonly", s => s.get(b.dataset.photo));
  if (!photo) { msg.textContent = T.noPhoto; return; }
  $("dialog img").src = URL.createObjectURL(new Blob([photo], { type: "image/jpeg" }));
  dialog.showModal();
});
dialog.onclose = () => URL.revokeObjectURL($("dialog img").src);

document.querySelectorAll(".editor").forEach(form => {
  const submit = async path => {
    try { await send(path, new FormData(form)); location.reload(); }
    catch (e) { form.querySelector("[role=alert]").textContent = e.message; }
  };
  form.onsubmit = event => { event.preventDefault(); submit("/save"); };
  form.onclick = ({ target: button }) => {
    const rows = form.querySelectorAll(".time");
    if ("more" in button.dataset) {
      const row = rows[rows.length - 1].cloneNode(true);
      row.querySelector("input").value = "";
      rows[rows.length - 1].after(row);
    } else if ("drop" in button.dataset && rows.length > 1) button.closest(".time").remove();
    else if (button.dataset.delete && confirm(button.dataset.delete)) submit("/delete");
  };
});

async function setUpNotifications() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.onmessage = () => { if (!busy) location.reload(); };
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  if (!reg.pushManager) {
    msg.textContent = T.icon;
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
      await reg.showNotification(T.on, { icon: "/icon.png" });
    } catch (e) { msg.textContent = T.off + e.message; }
  };
}
setUpNotifications().catch(e => msg.textContent = T.off + e.message);
navigator.storage?.persist?.();

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
if (tz !== document.body.dataset.tz)
  send("/timezone", tz).then(() => location.reload(), e => msg.textContent = T.notSaved + e.message);

setInterval(() => {
  if (!busy && !dialog.open && !$("details[open]")) location.reload();
}, 30000);

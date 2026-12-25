const $ = s => document.querySelector(s);
const cam = $("#cam"), msg = $("#msg"), notify = $("#notify");
const T = document.documentElement.lang === "zh-CN" ? {
  saving: "正在保存…", notSaved: "未保存：", icon: "要在 iPhone 上接收通知，请从主屏幕图标打开。",
  on: "用药提醒已开启", off: "通知未开启：",
} : {
  saving: "Saving…", notSaved: "Not saved: ",
  icon: "For notifications on iPhone, open this from its Home Screen icon.",
  on: "Medication reminders are on", off: "Notifications are off: ",
};
// The cat celebrates once, on the first screen after a photo.
if (sessionStorage.getItem("yay")) document.body.classList.add("yay");
sessionStorage.removeItem("yay");

let target, busy = false;

async function send(path, body) {
  const res = await fetch(path, { method: "POST", body });
  if (!res.ok) throw Error(await res.text());
}

// Photos are never kept. Earlier versions stored them on the phone, so clear those out.
indexedDB.deleteDatabase("photos");

document.querySelectorAll("[data-doses]").forEach(b => b.onclick = () => {
  target = b.dataset.doses; busy = true; cam.value = ""; cam.click();
});
cam.oncancel = () => busy = false;
cam.onchange = async () => {
  msg.textContent = T.saving;
  try {
    await send("/take", target);
    sessionStorage.setItem("yay", "1");
    location.reload();
  } catch (e) { msg.textContent = T.notSaved + e.message; busy = false; }
};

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

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
if (tz !== document.body.dataset.tz)
  send("/timezone", tz).then(() => location.reload(), e => msg.textContent = T.notSaved + e.message);

setInterval(() => {
  if (!busy && !$("details[open]")) location.reload();
}, 30000);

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

// Silence for the two-minute wait, then the chime. One file, because a locked iPhone
// lets sound that is already playing continue but not a new one start.
const sound = new Audio();
if ($("[data-use]")) fetch("/wait.m4a").then(r => r.blob())
  .then(file => sound.src = URL.createObjectURL(file)).catch(() => {}); // the notification still comes

/** Reloading would stop the sound, so swap in just the parts that change. */
async function refresh() {
  if (sound.paused) return location.reload();
  const page = new DOMParser().parseFromString(await (await fetch("/")).text(), "text/html");
  if (!page.querySelector("#drops")) return location.reload();
  for (const part of [".home", "#drops"]) $(part).replaceWith(page.querySelector(part));
  countDown();
}

function countDown() {
  document.querySelectorAll("[data-wait]").forEach(label => {
    label.end ??= Date.now() + Number(label.dataset.wait);
    const left = Math.ceil((label.end - Date.now()) / 1000);
    label.textContent = left > 0
      ? `${label.dataset.label} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : label.dataset.ready;
    if (left <= 0) { label.closest("button").disabled = false; label.removeAttribute("data-wait"); }
  });
}
countDown();
setInterval(countDown, 1000);

document.onclick = async event => {
  const photo = event.target.closest("[data-doses]"), drop = event.target.closest("[data-use]");
  if (photo) { target = photo.dataset.doses; busy = true; cam.value = ""; cam.click(); }
  if (!drop || busy) return;
  const undo = drop.getAttribute("aria-pressed") === "true";
  if (undo && !confirm(drop.dataset.undo)) return;
  busy = true;
  // Sound may only start inside the tap itself, so before anything is awaited.
  if (!undo && document.querySelectorAll("[data-use][aria-pressed=false]").length > 1) {
    sound.currentTime = 0;
    sound.play().catch(() => {});
  } else sound.pause();
  try {
    await send(undo ? "/undo" : "/use", drop.dataset.use);
    await refresh();
  } catch (e) { sound.pause(); msg.textContent = T.notSaved + e.message; }
  busy = false;
};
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
  navigator.serviceWorker.onmessage = () => { if (!busy) refresh(); };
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
  if (!busy && !$("details[open]")) refresh().catch(() => {}); // offline: try again next time
}, 30000);

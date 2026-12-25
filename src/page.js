import { room } from "./cat.js";
import { dayOf, dueDoses, keyOf, status, waitLeft } from "./schedule.js";

const escape = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const MARKS = { taken: "✓", none: "·", later: "·", due: "!", missed: "✗" };
const TEXT = {
  en: {
    takeAll: "Take all of these", photo: "Take photo", tapFirst: "Tap each one above first", ready: "Tap when done", wait: "Wait", undo: "Not taken yet? Undo", done: "Nothing due", yay: "Yay! Well done!", next: "Next", notify: "Turn on notifications",
    history: "Last 7 days", meds: "My medications", name: "Name", zhName: "Chinese name (optional)", time: "Time", addTime: "+ Add a time",
    addMed: "+ Add medication", edit: "Edit", save: "Save", remove: "Delete", other: "中文", otherLang: "zh",
    status: { taken: "taken", none: "none", later: "later", due: "due", missed: "missed" },
  },
  zh: {
    takeAll: "请使用以下全部药物", photo: "拍照", tapFirst: "请先逐个点选上面的药", ready: "用完点这里", wait: "请等待", undo: "还没用？撤销", done: "现在没有要用的药", yay: "太棒了！真乖！", next: "下次", notify: "开启通知",
    history: "最近 7 天", meds: "我的药物", name: "药名", zhName: "中文名（可不填）", time: "时间", addTime: "+ 添加时间",
    addMed: "+ 添加药物", edit: "编辑", save: "保存", remove: "删除", other: "English", otherLang: "en",
    status: { taken: "已用药", none: "无", later: "未到时间", due: "该用药了", missed: "漏用" },
  },
};

const layout = (body, lang = "en", attrs = "") => `<!doctype html><html lang="${lang === "zh" ? "zh-CN" : "en"}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Meds</title>
<link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/icon.png">
<link rel="icon" href="/icon.png"><link rel="stylesheet" href="/style.css"></head>
<body ${attrs}><main>${body}</main></body></html>`;

// Both languages, because the choice is only known after signing in.
export const loginPage = (error = "") => layout(`<h1>Meds 用药提醒</h1>
<form class="login" method="post" action="/login">
<input type="text" name="username" value="meds" autocomplete="username" hidden>
<input type="password" name="password" aria-label="Password 密码" placeholder="Password 密码" autocomplete="current-password" required>
<button class="main">Sign in 登录</button></form><p role="alert">${error}</p>`);

export function homePage({ meds, taken, used, now, tz, lang, publicKey }) {
  const t = TEXT[lang], nameOf = med => escape(lang === "zh" && med.zh || med.name);
  const list = items => `<ul>${items.map(med => `<li>${nameOf(med)}</li>`).join("")}</ul>`;
  const doses = dueDoses(meds, taken, now);
  const slots = Object.entries(Object.groupBy(meds, med => med.time));

  const clock = now.toISOString().slice(11, 16), next = slots.find(([time]) => time > clock) ?? slots[0];
  // With several due, each is ticked off as it is used, so the order and the waits are never a guess.
  const allUsed = doses.length === 1 || doses.every(d => used.has(keyOf(d)));
  const tick = dose => {
    const key = keyOf(dose), at = used.get(key), wait = at ? 0 : waitLeft(dose.med, doses, used, now);
    return `<li><button data-use="${key}" aria-pressed="${!!at}" ${wait ? "disabled" : ""} data-undo="${nameOf(dose.med)}: ${t.undo}">
${nameOf(dose.med)}<b ${wait ? `data-wait="${wait}" data-label="${t.wait}" data-ready="${t.ready}"` : ""}>${
      at ? `✓ ${new Date(at).toISOString().slice(11, 16)}` : wait ? t.wait : t.ready}</b></button></li>`;
  };
  const top = doses.length
    ? `${doses.length === 1 ? list([doses[0].med]) : `<ul class="drops">${doses.map(tick).join("")}</ul>`}
<button class="photo" data-doses="${doses.map(keyOf)}" ${allUsed ? "" : "disabled"}><span aria-hidden="true">📷</span>${allUsed ? t.photo : t.tapFirst}</button>`
    : next ? list(next[1]) : "";
  const hour = now.getUTCHours(), home = `<section class="home ${doses.length ? "due" : ""}">${room(hour < 7 || hour >= 19)}
<div class="bubble">${doses.length ? `<h1>${t.takeAll}</h1>` : `<h1 class="calm">${t.done}</h1><h1 class="cheer">${t.yay}</h1>
${next ? `<p class="next">${t.next} <strong>${next[0]}</strong></p>` : ""}`}</div></section>`;

  // One row per time of day, since one photo covers everything due then. The worst status wins.
  const days = [6, 5, 4, 3, 2, 1, 0].map(ago => dayOf(now, ago));
  const weekday = day => new Date(day).toLocaleDateString(lang === "zh" ? "zh-CN" : "en",
    { weekday: lang === "zh" ? "narrow" : "short", timeZone: "UTC" });
  const history = slots.map(([time, group]) => `<tr><th scope="row">${time}</th>${days.map(day => {
    const all = group.map(med => status(med, day, now, taken));
    const s = ["due", "missed", "later", "taken", "none"].find(x => all.includes(x));
    return `<td><span class="${s}" role="img" aria-label="${t.status[s]}">${MARKS[s]}</span></td>`;
  }).join("")}</tr>`).join("");

  const editor = group => {
    const old = escape(group[0]?.name ?? ""), zh = escape(group[0]?.zh ?? "");
    return `<form class="editor"><input type="hidden" name="old" value="${old}">
<label>${t.name}<input name="name" value="${old}" maxlength="100" autocomplete="off" required></label>
<label>${t.zhName}<input name="zh" value="${zh}" maxlength="100" autocomplete="off"></label>
<fieldset><legend>${t.time}</legend>${(group.length ? group : [{ time: "" }]).map(med => `<div class="time">
<input type="time" name="time" value="${med.time}" aria-label="${t.time}" required>
<button type="button" data-drop aria-label="${t.remove} ${t.time}">✕</button></div>`).join("")}
<button type="button" data-more>${t.addTime}</button></fieldset>
<p role="alert"></p><button class="main">${t.save}</button>${old && `
<button type="button" class="delete" data-delete="${t.remove} ${nameOf(group[0])}?">${t.remove}</button>`}</form>`;
  };
  const manage = Object.values(Object.groupBy(meds, med => med.name)).map(group => `<details class="med">
<summary><span>${nameOf(group[0])}<small>${group.map(med => med.time).join(" · ")}</small></span><b>${t.edit}</b></summary>
${editor(group)}</details>`).join("");

  return layout(`<form class="lang" method="post" action="/language"><button name="lang" value="${t.otherLang}">${t.other}</button></form>
${home}
<div id="msg" role="status"></div>
<button id="notify" class="main" hidden>${t.notify}</button>
<div id="drops">${top}</div>
<details><summary>${t.history}</summary>
<table><tr><td></td>${days.map(day => `<th scope="col">${weekday(day)}</th>`).join("")}</tr>${history}</table></details>
<details><summary>${t.meds}</summary>${manage}
<details class="med new"><summary>${t.addMed}</summary>${editor([])}</details></details>
<input id="cam" type="file" accept="image/*" capture="environment" hidden>
<script src="/app.js"></script>`, lang, `data-tz="${escape(tz)}" data-key="${publicKey}"`);
}

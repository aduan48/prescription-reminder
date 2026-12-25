import { dayOf, dueDoses, status } from "./schedule.js";

const escape = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const MARKS = { taken: "✓", none: "·", later: "·", due: "!", missed: "✗" };

const layout = (body, attrs = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Meds</title>
<link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/icon.png">
<link rel="icon" href="/icon.png"><link rel="stylesheet" href="/style.css"></head>
<body ${attrs}><main>${body}</main></body></html>`;

export const loginPage = (error = "") => layout(`<h1>Meds</h1>
<form class="login" method="post" action="/login">
<input type="text" name="username" value="meds" autocomplete="username" hidden>
<input type="password" name="password" aria-label="Password" placeholder="Password" autocomplete="current-password" required>
<button>Sign in</button></form><p role="alert">${error}</p>`);

export function homePage({ meds, taken, now, tz, publicKey }) {
  const doses = dueDoses(meds, taken, now), dueIds = new Set(doses.map(d => d.med.id));
  const card = doses.length && `<div class="due"><strong>Take all of these</strong>
<ul>${doses.map(({ med }) => `<li>${escape(med.name)} <small>Due ${med.time}</small></li>`).join("")}</ul>
<button data-doses="${doses.map(d => `${d.med.id}/${d.day}`)}">Take one photo</button></div>`;
  const rows = meds.map(med => {
    const cells = [6, 5, 4, 3, 2, 1, 0].map(ago => {
      const day = dayOf(now, ago), s = status(med, day, now, taken);
      const name = new Date(day).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" });
      return `<div><small>${name}</small>${s === "taken"
        ? `<button data-photo="${med.id}/${day}" aria-label="taken, view photo">✓</button>`
        : `<span role="img" aria-label="${s}">${MARKS[s]}</span>`}</div>`;
    }).join("");
    const remove = dueIds.has(med.id) ? "" : `<form method="post" action="/remove/${med.id}">
<button aria-label="Remove ${escape(med.name)} ${med.time}">Remove</button></form>`;
    return `<div class="med"><span>${escape(med.name)} <small>${med.time}</small></span>${remove}</div>
<div class="week">${cells}</div>`;
  }).join("");
  return layout(`<div id="msg" role="status"></div>
<button id="notify" hidden>Turn on notifications</button>
${card || "<p>Nothing due.</p>"}
<h2>Last 7 days</h2>${rows || "<p>No medications yet.</p>"}
<h2>Add medication</h2>
<form class="add" method="post" action="/add">
<input name="name" aria-label="Medication and dose" placeholder="Name and dose" maxlength="100" required>
<input name="time" type="time" aria-label="Time" required><button>Add</button></form>
<input id="cam" type="file" accept="image/*" capture="environment" hidden>
<dialog><img alt="Photo of this dose"><form method="dialog"><button>Close</button></form></dialog>
<script src="/app.js"></script>`, `data-tz="${escape(tz)}" data-key="${publicKey}"`);
}

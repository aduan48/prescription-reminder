import { homePage, loginPage } from "./page.js";
import { sendPush, vapid } from "./push.js";
import { dueDoses, keyOf, lateness, localNow } from "./schedule.js";

const ROUND = 15_000, BARRAGE = 10 * 60_000; // an alert every round for ten minutes, then one a minute
const COOKIE = "__Host-session";
const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'self'; media-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};
const text = (body, status = 200) => new Response(body, { status, headers: HEADERS });
const html = (body, status = 200, extra = {}) =>
  new Response(body, { status, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8", ...extra } });
const home = (extra = {}) => new Response(null, { status: 303, headers: { ...HEADERS, Location: "/", ...extra } });

/** The session is derived from the password, so changing the password signs every device out. */
async function sessionFor(password) {
  const bytes = s => new TextEncoder().encode(s);
  const key = await crypto.subtle.importKey("raw", bytes(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes("session")));
  return [...mac].map(b => b.toString(16).padStart(2, "0")).join("");
}
// 400 days is the longest browsers allow; every visit renews it.
const remember = session => ({
  "Set-Cookie": `${COOKIE}=${session}; Max-Age=34560000; Path=/; Secure; HttpOnly; SameSite=Lax`,
});

async function load(db) {
  const { results: saved } = await db.prepare("SELECT name, value FROM config WHERE name IN ('tz', 'lang')").all();
  const { tz = "America/New_York", lang = "en" } = Object.fromEntries(saved.map(c => [c.name, c.value]));
  const { results: meds } = await db.prepare("SELECT id, name, zh, time, created FROM meds WHERE active ORDER BY time, id").all();
  const { results: doses } = await db.prepare("SELECT med, day FROM doses WHERE day >= date('now', '-9 days')").all();
  const { results: used } = await db.prepare("SELECT med, day, at FROM used WHERE day >= date('now', '-3 days')").all();
  return { tz, lang, meds, used: new Map(used.map(u => [`${u.med}/${u.day}`, u.at])), taken: new Set(doses.map(d => `${d.med}/${d.day}`)), now: localNow(tz) };
}

async function login(request, env, session) {
  const { success } = await env.LOGIN_LIMIT.limit({ key: "login" });
  if (!success) return html(loginPage("Too many tries. Wait a minute. 尝试次数过多，请稍等一分钟。"), 429);
  const password = (await request.formData()).get("password");
  if (typeof password !== "string" || !password || await sessionFor(password) !== session)
    return html(loginPage("Wrong password. 密码错误。"), 401);
  return home(remember(session));
}

async function post(request, env, path, origin) {
  const db = env.DB, action = path.slice(1);
  if (action === "save" || action === "delete") {
    const form = await request.formData(), field = name => String(form.get(name) ?? "").trim();
    const { meds, taken, now } = await load(db);
    // A medication is every row with the same name, one row per time of day.
    const old = field("old"), group = meds.filter(m => m.name === old);
    if (!group.length && (old || action === "delete")) return text("This changed. Reopen the app. 内容已更改，请重新打开。", 409);
    if (dueDoses(group, taken, now).length) return text("Take the photo first. 请先拍照。", 409);
    const drop = med => db.prepare("UPDATE meds SET active = 0 WHERE id = ?").bind(med.id);
    if (action === "delete") {
      await db.batch(group.map(drop));
      return text("Saved");
    }
    const name = field("name"), zh = field("zh"), times = [...new Set(form.getAll("time"))].sort();
    if (!name || name.length > 100 || zh.length > 100 || !times.length || times.length > 24
      || !times.every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))
      return text("Enter a name and at least one time. 请填写药名和至少一个时间。", 400);
    if (name !== old && meds.some(m => m.name === name))
      return text("Already on your list. Edit that one. 已在列表中，请直接编辑。", 409);
    // Reuse rows whose time went away, so a moved dose keeps its history.
    const spare = group.filter(m => !times.includes(m.time)), added = times.filter(time => !group.some(m => m.time === time));
    await db.batch([
      ...group.map(m => db.prepare("UPDATE meds SET name = ?, zh = ? WHERE id = ?").bind(name, zh || null, m.id)),
      ...added.map((time, i) => spare[i]
        ? db.prepare("UPDATE meds SET time = ? WHERE id = ?").bind(time, spare[i].id)
        // Whole minute, so a dose set for the current minute still fires today.
        : db.prepare("INSERT INTO meds (name, zh, time, created) VALUES (?, ?, ?, ?)")
          .bind(name, zh || null, time, now.toISOString().slice(0, 16))),
      ...spare.slice(added.length).map(drop),
    ]);
    return text("Saved");
  }
  if (action === "use" || action === "undo") {
    const { meds, taken, now } = await load(db), key = await request.text();
    const dose = dueDoses(meds, taken, now).find(d => keyOf(d) === key);
    if (!dose) return text("This is not due now. 现在不需要用这个药。", 409);
    await (action === "use"
      ? db.prepare("INSERT OR IGNORE INTO used VALUES (?, ?, ?)").bind(dose.med.id, dose.day, now.getTime())
      : db.prepare("DELETE FROM used WHERE med = ? AND day = ?").bind(dose.med.id, dose.day)).run();
    return text("Saved");
  }
  if (action === "take") {
    const { meds, taken, used, now } = await load(db), doses = dueDoses(meds, taken, now);
    // Only what the page listed, so a dose that came due since then still nags.
    const listed = (await request.text()).split(","), done = doses.filter(d => listed.includes(keyOf(d)));
    if (!done.length) return text("Nothing here is due", 409);
    if (done.length > 1 && !done.every(d => used.has(keyOf(d)))) return text("Tap each drop first. 请先逐个点选。", 409);
    // shortcut: trusts the page that a photo was taken, add image recognition if you cheat
    const insert = db.prepare("INSERT OR IGNORE INTO doses VALUES (?, ?, ?)");
    await db.batch(done.map(d => insert.bind(d.med.id, d.day, now.toISOString().slice(0, 19))));
    return text("Saved");
  }
  if (action === "language") {
    const lang = (await request.formData()).get("lang");
    if (lang !== "en" && lang !== "zh") return text("Unknown language", 400);
    await db.prepare("INSERT OR REPLACE INTO config VALUES ('lang', ?)").bind(lang).run();
    return home();
  }
  if (action === "timezone") {
    const tz = await request.text();
    try { localNow(tz); } catch { return text("Unknown time zone", 400); }
    await db.prepare("INSERT OR REPLACE INTO config VALUES ('tz', ?)").bind(tz).run();
    return text("Saved");
  }
  if (action === "subscribe") {
    const endpoint = await request.text();
    if (!URL.canParse(endpoint) || new URL(endpoint).protocol !== "https:") return text("Bad subscription", 400);
    await db.prepare("INSERT OR REPLACE INTO subs VALUES (?, ?)").bind(endpoint, origin).run();
    return text("Saved");
  }
  return text("Not found", 404);
}

export default {
  async fetch(request, env) {
    if (!env.PASSWORD || env.PASSWORD.length < 8) return text("Set a PASSWORD secret of at least 8 characters", 500);
    const { pathname, origin } = new URL(request.url), session = await sessionFor(env.PASSWORD);
    if (request.method === "POST" && pathname === "/login") return login(request, env, session);

    const cookies = (request.headers.get("Cookie") ?? "").split("; ");
    if (!cookies.includes(`${COOKIE}=${session}`))
      return request.method === "GET" && pathname === "/" ? html(loginPage()) : text("Sign in first", 401);

    if (request.method === "POST") return post(request, env, pathname, origin);
    if (request.method !== "GET" || pathname !== "/") return text("Not found", 404);
    const { publicKey } = await vapid(env.DB);
    return html(homePage({ ...await load(env.DB), publicKey }), 200, remember(session));
  },

  async scheduled(event, env) {
    // Cron runs once a minute, so stay awake inside that minute to alert more often.
    for (let round = 0; round < 60_000 / ROUND; round++) {
      if (round) await new Promise(done => setTimeout(done, ROUND));
      const { meds, taken, used, now } = await load(env.DB), doses = dueDoses(meds, taken, now);
      if (!doses.length) return;
      const late = lateness(doses, used, now);
      if (late >= BARRAGE && round) return;
      if (late >= 0) await alertAll(env);
    }
  },
};

async function alertAll(env) {
  const { results: subs } = await env.DB.prepare("SELECT endpoint, origin FROM subs").all();
  const keys = await vapid(env.DB);
  await Promise.all(subs.map(async sub => {
    try {
      const res = await sendPush(sub, keys);
      if (res.status === 404 || res.status === 410)
        await env.DB.prepare("DELETE FROM subs WHERE endpoint = ?").bind(sub.endpoint).run();
      else if (!res.ok) console.error("push refused", res.status, await res.text());
    } catch (e) { console.error("push failed", e.message); }
  }));
}

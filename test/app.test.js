import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, mock, test } from "node:test";
import { dueDoses, lateness, localNow, WAIT, waitLeft } from "../src/schedule.js";
import worker from "../src/worker.js";

const at = s => new Date(s + "Z");
const med = (time, created = "2026-01-01T00:00") => ({ id: 1, name: "A", time, created });
const days = (m, now, taken = []) => dueDoses([m], new Set(taken), at(now)).map(d => d.day);

test("a dose is due for four hours, past midnight, and not before it was added", () => {
  assert.deepEqual(days(med("08:00"), "2026-01-05T07:59"), []);
  assert.deepEqual(days(med("08:00"), "2026-01-05T08:00"), ["2026-01-05"]);
  assert.deepEqual(days(med("08:00"), "2026-01-05T12:00"), []);
  assert.deepEqual(days(med("23:50"), "2026-01-06T00:30"), ["2026-01-05"]);
  assert.deepEqual(days(med("08:00", "2026-01-05T09:00"), "2026-01-05T09:01"), []);
  assert.deepEqual(days(med("08:00"), "2026-01-05T08:01", ["1/2026-01-05"]), []);
});

test("only drops in the same eye wait for each other", () => {
  const now = at("2026-01-05T08:01"), day = "2026-01-05";
  const dose = (id, name, zh) => ({ med: { ...med("08:00"), id, name, zh }, day });
  const doses = [dose(1, "A, RIGHT eye"), dose(2, "B, right eye"), dose(3, "C, LEFT eye"), dose(4, "D"), dose(5, "E", "左眼")];
  const used = new Map([["1/2026-01-05", now - 30_000]]);
  assert.deepEqual(doses.slice(1).map(d => waitLeft(d.med, doses, used, now)), [90_000, 0, 90_000, 0]);
  assert.equal(lateness(doses, used, now), -90_000);
  assert.equal(lateness(doses, new Map(), now), 60_000);
});

test("local time follows daylight saving", () => {
  assert.equal(localNow("America/New_York", at("2026-01-05T13:00:00")).toISOString(), "2026-01-05T08:00:00.000Z");
  assert.equal(localNow("America/New_York", at("2026-07-05T12:00:00")).toISOString(), "2026-07-05T08:00:00.000Z");
});

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0001_init", "0002_chinese_names", "0003_used"])
    sqlite.exec(readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), "utf8"));
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => sqlite.prepare(sql).run(...args),
    first: async column => sqlite.prepare(sql).get(...args)?.[column] ?? null,
  });
  let allowed = true;
  const env = { DB: { prepare, batch: list => Promise.all(list.map(s => s.run())) }, PASSWORD: "test-password", LOGIN_LIMIT: { limit: async () => ({ success: allowed }) } };
  const call = (path, { body, cookie = "" } = {}) => worker.fetch(new Request("https://meds.example" + path,
    { method: body === undefined ? "GET" : "POST", body, headers: { Cookie: cookie } }), env);
  const signIn = async password => call("/login", { body: new URLSearchParams({ password }) });
  return { sqlite, env, call, signIn, block: () => allowed = false };
}
const cookieOf = res => res.headers.get("Set-Cookie").split(";")[0];

test("nothing is visible or changeable without signing in", async () => {
  const { sqlite, env, call, signIn, block } = setup();
  sqlite.exec("INSERT INTO meds VALUES (1, 'Secret drug', '08:00', '2026-01-01T00:00', 1, NULL)");
  for (const cookie of ["", "__Host-session=wrong"]) {
    assert.doesNotMatch(await (await call("/", { cookie })).text(), /Secret drug/);
    for (const path of ["/save", "/delete", "/take", "/use", "/undo", "/subscribe", "/timezone", "/language"])
      assert.equal((await call(path, { body: "x", cookie })).status, 401);
  }
  const bad = await signIn("nope");
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get("Set-Cookie"), null);

  const good = await signIn("test-password"), cookie = cookieOf(good);
  assert.match(good.headers.get("Set-Cookie"), /Max-Age=34560000; Path=\/; Secure; HttpOnly/);
  assert.match(await (await call("/", { cookie })).text(), /Secret drug/);

  env.PASSWORD = "changed-password";
  assert.doesNotMatch(await (await call("/", { cookie })).text(), /Secret drug/);
  block();
  assert.equal((await signIn("changed-password")).status, 429);
  env.PASSWORD = "";
  assert.equal((await call("/")).status, 500);
});

const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout;
afterEach(() => { mock.timers.reset(); Object.assign(globalThis, { fetch: realFetch, setTimeout: realTimeout }); });

test("due doses push until one photo covers all of them", async () => {
  const { sqlite, env, call, signIn } = setup(), cookie = cookieOf(await signIn("test-password"));
  const now = localNow("America/New_York", new Date(Date.now() - 60_000)).toISOString();
  sqlite.prepare("INSERT INTO meds VALUES (1, '<b>A', ?, '2026-01-01T00:00', 1, NULL)").run(now.slice(11, 16));
  sqlite.prepare("INSERT INTO meds VALUES (2, 'C', ?, '2026-01-01T00:00', 1, NULL)").run(now.slice(11, 16));
  assert.equal((await call("/subscribe", { body: "http://insecure.example", cookie })).status, 400);
  await call("/subscribe", { body: "https://push.example/abc", cookie });

  const sent = [];
  let status = 201;
  globalThis.fetch = async (url, init) => { sent.push({ url, ...init }); return new Response(null, { status }); };
  globalThis.setTimeout = run => realTimeout(run, 0);
  await worker.scheduled({}, env);
  assert.equal(sent.length, 4, "four alerts a minute");
  assert.equal(sent[0].body, undefined);
  const [, jwt, k] = sent[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  const [head, claims, signature] = jwt.split("."), raw = s => Buffer.from(s, "base64url");
  assert.equal(JSON.parse(raw(claims)).aud, "https://push.example");
  const alg = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", raw(k), alg, false, ["verify"]);
  assert.ok(await crypto.subtle.verify(alg, key, raw(signature), Buffer.from(`${head}.${claims}`)));

  assert.match(await (await call("/", { cookie })).text(), /&#60;b&#62;A/);
  assert.equal((await call("/save", { body: new URLSearchParams({ old: "C", name: "C", time: "03:00" }), cookie })).status, 409);
  const day = now.slice(0, 10), take = async body => (await call("/take", { body, cookie })).status;
  assert.equal(await take("1/2020-01-01"), 409);
  assert.equal(await take(`1/${day}`), 200);
  assert.equal((await call("/delete", { body: new URLSearchParams({ old: "C" }), cookie })).status, 200);
  await worker.scheduled({}, env);
  assert.equal(sent.length, 4, "deleting a due medication stops its alerts");
  sqlite.exec("DELETE FROM doses; UPDATE meds SET active = 1");
  const post = async (path, body) => (await call(path, { body, cookie })).status;
  assert.equal(await take(`1/${day},2/${day}`), 409, "each drop must be ticked first");
  assert.equal(await post("/use", "9/2020-01-01"), 409);
  assert.equal(await post("/use", `1/${day}`), 200);
  await worker.scheduled({}, env);
  assert.equal(sent.length, 4, "quiet while waiting between drops");
  assert.match(await (await call("/", { cookie })).text(), /data-wait="1\d{5}"/);
  sqlite.exec("UPDATE used SET at = at - 125000");
  await worker.scheduled({}, env);
  assert.equal(sent.length, 8, "alerts again once the wait is over");
  assert.equal(await post("/undo", `1/${day}`), 200);
  assert.equal(await post("/use", `1/${day}`), 200);
  assert.equal(await post("/use", `2/${day}`), 200);
  assert.equal(await take(`1/${day},2/${day}`), 200);
  await worker.scheduled({}, env);
  assert.equal(sent.length, 8);

  sqlite.exec("DELETE FROM doses; DELETE FROM used");
  status = 410;
  await worker.scheduled({}, env);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM subs").get().n, 0);
});

test("medications can be added, edited and deleted", async () => {
  const { sqlite, call, signIn } = setup(), cookie = cookieOf(await signIn("test-password"));
  const post = async (path, old, name, ...times) =>
    (await call(path, { cookie, body: new URLSearchParams([["old", old], ["name", name], ...times.map(t => ["time", t])]) })).status;
  const rows = () => sqlite.prepare("SELECT id, name, time FROM meds WHERE active ORDER BY id").all().map(r => `${r.id} ${r.name} ${r.time}`);
  // Times just after now, so nothing here is due while the test runs.
  const soon = [1, 2, 3, 4].map(h => localNow("America/New_York", new Date(Date.now() + h * 3_600_000)).toISOString().slice(11, 16));
  assert.deepEqual([await post("/save", "", "B", "99:99"), await post("/save", "", " ", soon[0]), await post("/save", "", "B")], [400, 400, 400]);
  assert.equal(await post("/save", "", "B", soon[0], soon[1], soon[1]), 200);
  assert.equal(rows().length, 2);
  assert.equal(await post("/save", "", "B", soon[2]), 409);
  assert.equal(await post("/save", "gone", "X", soon[2]), 409);

  const kept = sqlite.prepare("SELECT id FROM meds WHERE time = ?").get(soon[0]).id;
  assert.equal(await post("/save", "B", "Better", soon[0], soon[2], soon[3]), 200);
  assert.equal(rows().length, 3);
  assert.ok(rows().includes(`${kept} Better ${soon[0]}`));
  assert.ok(rows().every(r => r.includes("Better") && !r.includes(soon[1])));
  assert.deepEqual(sqlite.prepare("SELECT count(*) AS n FROM meds").get().n, 3, "the moved dose reused its row");
  assert.equal(await post("/save", "Better", "Better", soon[0]), 200);
  assert.deepEqual(rows(), [`${kept} Better ${soon[0]}`]);
  assert.equal(await post("/delete", "Better"), 200);
  assert.deepEqual(rows(), []);
});

test("Chinese mode uses the Chinese name when there is one", async () => {
  const { sqlite, call, signIn } = setup(), cookie = cookieOf(await signIn("test-password"));
  sqlite.exec("INSERT INTO meds VALUES (1, 'Iron', '08:00', '2026-01-01T00:00', 1, '铁剂'), (2, 'Zinc', '08:00', '2026-01-01T00:00', 1, NULL)");
  const page = async () => (await call("/", { cookie })).text();
  const pick = async lang => (await call("/language", { cookie, body: new URLSearchParams({ lang }) })).status;
  assert.match(await page(), /lang="en"[^]*Iron[^]*Last 7 days/);
  assert.deepEqual([await pick("fr"), await pick("zh")], [400, 303]);
  const chinese = await page();
  assert.match(chinese, /lang="zh-CN"[^]*铁剂[^]*最近 7 天/);
  assert.match(chinese, /Zinc/);
});

test("waits: alerts every 15 seconds, quiet for two minutes after a drop, then again until the photo", async () => {
  // A future day, because the database compares days with the real clock.
  const start = Date.parse("2099-01-05T08:00:00-05:00"), seconds = () => (Date.now() - start) / 1000;
  mock.timers.enable({ apis: ["Date"], now: start });
  const { sqlite, env, call, signIn } = setup(), cookie = cookieOf(await signIn("test-password"));
  sqlite.exec(`INSERT INTO meds VALUES (1, 'Test A, RIGHT eye', '08:00', '2026-01-01T00:00', 1, NULL),
    (2, 'Test B, RIGHT eye', '08:00', '2026-01-01T00:00', 1, NULL); INSERT INTO subs VALUES ('https://push.example/abc', 'https://meds.example')`);
  let alerts = [];
  globalThis.fetch = async () => { alerts.push(seconds()); return new Response(null, { status: 201 }); };
  globalThis.setTimeout = (run, ms) => { mock.timers.setTime(Date.now() + ms); return realTimeout(run, 0); };
  const minute = async n => { mock.timers.setTime(start + n * 60_000); alerts = []; await worker.scheduled({}, env); return alerts; };
  const post = async (path, body) => (await call(path, { body, cookie })).status;
  const locked = async () => /data-use="2[^>]*disabled/.test(await (await call("/", { cookie })).text());
  const A = "1/2099-01-05", B = "2/2099-01-05";

  assert.deepEqual(await minute(-1), []);
  assert.deepEqual(await minute(0), [0, 15, 30, 45]);
  mock.timers.setTime(start + 70_000);
  assert.equal(await post("/use", A), 200); // the wait runs from 1:10 to 3:10
  assert.deepEqual(await minute(2), []);
  mock.timers.setTime(start + 189_000);
  assert.equal(await locked(), true, "still locked a second early");
  assert.deepEqual(await minute(3), [195, 210, 225]);
  assert.equal(await locked(), false);
  assert.equal(await post("/take", `${A},${B}`), 409, "no photo until both are ticked");

  assert.deepEqual(await minute(12), [720, 735, 750, 765], "every 15 seconds for the ten minutes to 13:10");
  assert.deepEqual([await minute(13), await minute(14)], [[780], [840]], "then once a minute");
  assert.equal(await post("/use", B), 200);
  assert.equal(await post("/take", `${A},${B}`), 200);
  assert.deepEqual(await minute(20), []);
});

test("the timer sound lasts for the wait plus 18 seconds of chime", () => {
  const file = readFileSync(new URL("../public/wait.m4a", import.meta.url)), header = file.indexOf("mvhd");
  assert.equal(Math.round(file.readUInt32BE(header + 20) / file.readUInt32BE(header + 16)), WAIT / 1000 + 18);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, test } from "node:test";
import { dueDoses, localNow, shouldNag } from "../src/schedule.js";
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

test("nags every minute, then every five", () => {
  const nags = t => shouldNag(dueDoses([med("08:00")], new Set(), at("2026-01-05T" + t)), at("2026-01-05T" + t));
  assert.deepEqual(["07:59", "08:01", "08:16", "08:20"].map(nags), [false, true, false, true]);
});

test("local time follows daylight saving", () => {
  assert.equal(localNow("America/New_York", at("2026-01-05T13:00:00")).toISOString(), "2026-01-05T08:00:00.000Z");
  assert.equal(localNow("America/New_York", at("2026-07-05T12:00:00")).toISOString(), "2026-07-05T08:00:00.000Z");
});

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0001_init", "0002_chinese_names"])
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
    for (const path of ["/save", "/delete", "/take", "/subscribe", "/timezone", "/language"])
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

const realFetch = globalThis.fetch;
afterEach(() => globalThis.fetch = realFetch);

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
  await worker.scheduled({}, env);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body, undefined);
  const [, jwt, k] = sent[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  const [head, claims, signature] = jwt.split("."), raw = s => Buffer.from(s, "base64url");
  assert.equal(JSON.parse(raw(claims)).aud, "https://push.example");
  const alg = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", raw(k), alg, false, ["verify"]);
  assert.ok(await crypto.subtle.verify(alg, key, raw(signature), Buffer.from(`${head}.${claims}`)));

  assert.match(await (await call("/", { cookie })).text(), /&#60;b&#62;A/);
  for (const [path, old] of [["/delete", "C"], ["/save", "C"]])
    assert.equal((await call(path, { body: new URLSearchParams({ old, name: "C", time: "03:00" }), cookie })).status, 409);
  const day = now.slice(0, 10), take = async body => (await call("/take", { body, cookie })).status;
  assert.equal(await take("1/2020-01-01"), 409);
  assert.equal(await take(`1/${day}`), 200);
  assert.equal((await call("/delete", { body: new URLSearchParams({ old: "C" }), cookie })).status, 409);
  sqlite.exec("DELETE FROM doses");
  assert.equal(await take(`1/${day},2/${day}`), 200);
  await worker.scheduled({}, env);
  assert.equal(sent.length, 1);

  sqlite.exec("DELETE FROM doses");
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

"""Medication reminders that keep nagging until you take a photo. Run: python3 app.py"""
import json
import secrets
import socket
import sqlite3
import threading
import time
import urllib.request
from contextlib import closing
from datetime import datetime, timedelta
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

DB = Path(__file__).with_name("meds.db")
PORT = 8000
WINDOW = timedelta(hours=4)  # after this a dose counts as missed and the nagging stops
MAX_PHOTO = 5_000_000


def query(sql, *args):
    with closing(sqlite3.connect(DB, timeout=10)) as db, db:
        return db.execute(sql, args).fetchall()


def setup():
    query("CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY, value TEXT)")
    query("""CREATE TABLE IF NOT EXISTS meds (id INTEGER PRIMARY KEY, name TEXT, time TEXT,
             created TEXT, active INTEGER DEFAULT 1)""")
    query("""CREATE TABLE IF NOT EXISTS doses (med INTEGER, day TEXT, taken TEXT, photo BLOB,
             PRIMARY KEY (med, day))""")
    for name in ("key", "topic"):
        query("INSERT OR IGNORE INTO config VALUES (?, ?)", name, secrets.token_hex(6))
    DB.chmod(0o600)
    return dict(query("SELECT name, value FROM config"))


def meds():
    return query("SELECT id, name, time, created FROM meds WHERE active ORDER BY time, id")


def status(med, day, now, taken):
    """One of: taken, none (before the med was added), later, due, missed."""
    at = datetime.fromisoformat(f"{day}T{med[2]}")
    if (med[0], str(day)) in taken:
        return "taken"
    if at < datetime.fromisoformat(med[3]):
        return "none"
    if now < at:
        return "later"
    return "due" if now < at + WINDOW else "missed"


def due(now):
    taken = set(query("SELECT med, day FROM doses"))
    # Yesterday too, so a late-evening dose keeps nagging past midnight.
    days = (now.date() - timedelta(days=1), now.date())
    return [(m, d) for m in meds() for d in days if status(m, d, now, taken) == "due"]


def should_nag(doses, now):
    """Every minute for 15 minutes, then every 5, to stay under ntfy's free daily limit."""
    if not doses:
        return False
    newest = max(datetime.fromisoformat(f"{d}T{m[2]}") for m, d in doses)
    late = int((now - newest).total_seconds() // 60)
    return late < 15 or late % 5 == 0


def app_url(key):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 1))  # sends nothing, only picks the LAN address
            ip = s.getsockname()[0]
        except OSError:
            ip = "127.0.0.1"
    return f"http://{ip}:{PORT}/{key}/"


def notify(config, title, message, priority):
    # Goes through the public ntfy.sh, so never put medication names in here.
    body = {"topic": f"meds-{config['topic']}", "title": title, "message": message,
            "priority": priority, "click": app_url(config["key"])}
    req = urllib.request.Request("https://ntfy.sh/", json.dumps(body).encode())
    urllib.request.urlopen(req, timeout=15).close()


def nag_forever(config):
    while True:
        try:
            now = datetime.now()
            if should_nag(due(now), now):
                notify(config, "Medication due", "Tap and take a photo to stop this.", 5)
        except Exception as e:  # a network blip must not end the reminders
            print(f"{datetime.now():%H:%M} reminder failed: {e}", flush=True)
        time.sleep(60)


PAGE = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Meds</title>
<style>
:root{color-scheme:light dark}
body{font:17px system-ui;max-width:28rem;margin:auto;padding:1.5rem}
h2{font-size:1rem;margin:2.5rem 0 .75rem}
button,input{font:inherit;padding:.75rem;border-radius:.6rem;border:1px solid #8888;box-sizing:border-box}
.due{border:2px solid;border-radius:.8rem;padding:1rem;margin-bottom:1rem}
.due button{width:100%%;margin-top:.75rem;background:CanvasText;color:Canvas}
.add{display:flex;flex-wrap:wrap;gap:.5rem}.add [name=name]{flex:1 1 100%%}.add [type=time]{flex:1}
.med{display:flex;justify-content:space-between;align-items:center;margin-top:1rem}
.med button{border:0;background:none;text-decoration:underline;padding:.5rem}
.week{display:grid;grid-template-columns:repeat(7,1fr);text-align:center}
small{display:block;opacity:.7}
</style>
<main><div id="msg" role="status"></div>%s
<h2>Last 7 days</h2>%s
<h2>Add medication</h2>
<form class="add" method="post" action="add">
<input name="name" aria-label="Medication and dose" placeholder="Name and dose" maxlength="100" required>
<input name="time" type="time" aria-label="Time" required><button>Add</button></form>
<input id="cam" type="file" accept="image/*" capture="environment" hidden></main>
<script>
const cam = document.getElementById('cam'), msg = document.getElementById('msg');
let target, busy = false;
document.querySelectorAll('[data-dose]').forEach(b => b.onclick = () => {
  target = b.dataset.dose; busy = true; cam.value = ''; cam.click();
});
cam.oncancel = () => busy = false;
cam.onchange = async () => {
  msg.textContent = 'Saving…';
  try {
    const img = await createImageBitmap(cam.files[0]);
    const c = document.createElement('canvas'), k = Math.min(1, 1000 / Math.max(img.width, img.height));
    c.width = img.width * k; c.height = img.height * k;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const body = await new Promise(r => c.toBlob(r, 'image/jpeg', .8));
    const res = await fetch('take/' + target, {method: 'POST', body});
    if (!res.ok) throw Error(await res.text());
    location.reload();
  } catch (e) { msg.textContent = 'Not saved: ' + e.message; busy = false; }
};
setInterval(() => {
  if (!busy && !document.querySelector('[name=name]').value && document.activeElement.tagName !== 'INPUT')
    location.reload();
}, 30000);
</script></html>"""


def render(now):
    doses = due(now)
    cards = "".join(
        f'<div class="due"><strong>{escape(m[1])}</strong><small>Due {m[2]}</small>'
        f'<button data-dose="{m[0]}/{d}">Take photo</button></div>' for m, d in doses)
    taken = set(query("SELECT med, day FROM doses"))
    due_ids = {m[0] for m, _ in doses}
    marks = {"taken": "✓", "none": "·", "later": "·", "due": "!", "missed": "✗"}
    rows = ""
    for m in meds():
        cells = ""
        for i in range(6, -1, -1):
            day = now.date() - timedelta(days=i)
            s = status(m, day, now, taken)
            mark = f'<span role="img" aria-label="{s}">{marks[s]}</span>'
            if s == "taken":
                mark = f'<a href="photo/{m[0]}/{day}" aria-label="taken, view photo">✓</a>'
            cells += f"<div><small>{day:%a}</small>{mark}</div>"
        remove = "" if m[0] in due_ids else (
            f'<form method="post" action="remove/{m[0]}">'
            f'<button aria-label="Remove {escape(m[1])}">Remove</button></form>')
        rows += (f'<div class="med"><span>{escape(m[1])} <small>{m[2]}</small></span>{remove}</div>'
                 f'<div class="week">{cells}</div>')
    return PAGE % (cards or "<p>Nothing due.</p>", rows or "<p>No medications yet.</p>")


class Handler(BaseHTTPRequestHandler):
    timeout = 30
    key = ""

    def log_message(self, *args):
        pass

    def reply(self, code, body="", kind="text/plain; charset=utf-8", **headers):
        body = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        for k, v in {"Content-Type": kind, "Content-Length": len(body),
                     "Cache-Control": "no-store", **headers}.items():
            self.send_header(k, str(v))
        self.end_headers()
        self.wfile.write(body)

    def route(self):
        """Path parts after the secret key, or None if the key is wrong."""
        _, key, *parts = self.path.split("/") + [""]
        return parts[:-1] if secrets.compare_digest(key.encode(), self.key.encode()) else None

    def do_GET(self):
        parts = self.route()
        if parts == [""]:
            return self.reply(200, render(datetime.now()), "text/html; charset=utf-8")
        if parts and len(parts) == 3 and parts[0] == "photo":
            found = query("SELECT photo FROM doses WHERE med = ? AND day = ?", *parts[1:])
            if found:
                return self.reply(200, found[0][0], "image/jpeg")
        self.reply(404, "Not found")

    def do_POST(self):
        parts = self.route()
        if not parts:
            return self.reply(404, "Not found")
        size = self.headers.get("Content-Length", "")
        if not size.isdigit() or int(size) > MAX_PHOTO:
            return self.reply(413, "Too large")
        body, now = self.rfile.read(int(size)), datetime.now()

        if parts == ["add"]:
            form = parse_qs(body.decode(errors="replace"))
            name = form.get("name", [""])[0].strip()
            try:
                at = datetime.strptime(form.get("time", [""])[0], "%H:%M").strftime("%H:%M")
            except ValueError:
                at = ""
            if not at or not 0 < len(name) <= 100:
                return self.reply(400, "Enter a name and a time")
            # Whole minute, so a dose set for the current minute still fires today.
            query("INSERT INTO meds (name, time, created) VALUES (?, ?, ?)",
                  name, at, now.isoformat(timespec="minutes"))
        elif len(parts) == 2 and parts[0] == "remove":
            if parts[1] in {str(m[0]) for m, _ in due(now)}:
                return self.reply(409, "Take the photo first")
            query("UPDATE meds SET active = 0 WHERE id = ?", parts[1])
        elif len(parts) == 3 and parts[0] == "take":
            if parts[1:] not in [[str(m[0]), str(d)] for m, d in due(now)]:
                return self.reply(409, "This dose is not due")
            # shortcut: checks that it is a photo, not that it shows pills; add image recognition if you cheat
            if not body.startswith(b"\xff\xd8\xff"):
                return self.reply(400, "Not a photo")
            query("INSERT OR IGNORE INTO doses VALUES (?, ?, ?, ?)",
                  *parts[1:], now.isoformat(timespec="seconds"), body)
            return self.reply(200, "Saved")
        else:
            return self.reply(404, "Not found")
        self.reply(303, Location=f"/{self.key}/")


def main():
    config = setup()
    Handler.key = config["key"]
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"App:        {app_url(config['key'])}\nntfy topic: meds-{config['topic']}", flush=True)
    try:
        notify(config, "Medication reminders are on", "Tap to open the app.", 3)
    except Exception as e:
        print(f"Could not reach ntfy.sh, so no notifications yet: {e}", flush=True)
    threading.Thread(target=nag_forever, args=(config,), daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

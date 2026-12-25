import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from http.server import ThreadingHTTPServer
from pathlib import Path

import app

JPEG = b"\xff\xd8\xff test"


class AppTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app.DB = Path(tmp.name) / "meds.db"
        app.Handler.key = app.setup()["key"]

    def add(self, at, created="2026-01-01T00:00"):
        app.query("INSERT INTO meds (name, time, created) VALUES ('<b>A', ?, ?)", at, created)

    def due_days(self, now):
        return [str(d) for _, d in app.due(datetime.fromisoformat(now))]

    def test_due_window(self):
        self.add("08:00")
        self.assertEqual(self.due_days("2026-01-05T07:59"), [])
        self.assertEqual(self.due_days("2026-01-05T08:00"), ["2026-01-05"])
        self.assertEqual(self.due_days("2026-01-05T12:00"), [])

    def test_due_past_midnight(self):
        self.add("23:50")
        self.assertEqual(self.due_days("2026-01-06T00:30"), ["2026-01-05"])

    def test_not_due_for_time_before_it_was_added(self):
        self.add("08:00", "2026-01-05T09:00")
        self.assertEqual(self.due_days("2026-01-05T09:01"), [])

    def test_nag_schedule(self):
        self.add("08:00")
        def nags(t):
            now = datetime.fromisoformat(f"2026-01-05T{t}")
            return app.should_nag(app.due(now), now)
        self.assertEqual([nags(t) for t in ("07:59", "08:01", "08:16", "08:20")],
                         [False, True, False, True])

    def test_only_a_photo_clears_a_due_dose(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        root = f"http://127.0.0.1:{server.server_port}/"

        def call(path, body=None, key=app.Handler.key):
            try:
                with urllib.request.urlopen(f"{root}{key}/{path}", body, timeout=5) as r:
                    return r.status, r.read()
            except urllib.error.HTTPError as e:
                with e:
                    return e.code, e.read()

        at = datetime.now() - timedelta(minutes=1)
        self.add(f"{at:%H:%M}")
        take = f"take/1/{at.date()}"
        self.assertEqual(call("", key="wrong")[0], 404)
        self.assertEqual(call("remove/1", b"")[0], 409)
        self.assertEqual(call(take, b"not a photo")[0], 400)
        self.assertEqual(len(app.due(datetime.now())), 1)
        self.assertIn(b"&lt;b&gt;A", call("")[1])
        self.assertEqual(call(take, JPEG)[0], 200)
        self.assertEqual(app.due(datetime.now()), [])
        self.assertEqual(call(f"photo/1/{at.date()}"), (200, JPEG))
        self.assertEqual(call("add", b"name=B&time=99:99")[0], 400)
        self.assertEqual(call("add", b"name=B&time=09:30")[0], 200)
        self.assertEqual(len(app.meds()), 2)


if __name__ == "__main__":
    unittest.main()

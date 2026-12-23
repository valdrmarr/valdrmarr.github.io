"""Offline tests only. The fake API owns a separate in-memory feed for each test."""
import base64
import copy
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, main, mock

ROOT = Path(__file__).resolve().parents[1]
FILE = ROOT / ".github/scripts/iron_joker_notices.py"
spec = importlib.util.spec_from_file_location("notices", FILE)
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)

NOW = datetime(2026, 12, 23, 8, 30, 0, tzinfo=timezone.utc)
ENV = {"GITHUB_REPOSITORY": app.REPO, "GITHUB_REF": "refs/heads/main",
       "GITHUB_WORKFLOW_REF": app.WORKFLOW, "GITHUB_EVENT_NAME": "workflow_dispatch",
       "GITHUB_ACTOR": "valdrmarr", "GITHUB_TRIGGERING_ACTOR": "valdrmarr", "GITHUB_RUN_ATTEMPT": "1"}
FORM = {"operation": "Опубликовать", "id": "v0711-welcome", "type": "Новость",
        "title": "Добро пожаловать", "body": "Правила турнирного стола появились в клубе."}
BUTTON = {"label": "Скачать APK", "url": app.PREFIXES[1] + "download/android-latest/Iron-Joker.apk"}
SAMPLE = {"type": "news", "id": FORM["id"], "title": FORM["title"], "body": FORM["body"],
          "start": "2026-12-23T08:30:00Z", "end": "2026-12-30T08:30:00Z",
          "minCode": 7011, "maxCode": 7011}


class GitHub:
    def __init__(self, items=()):
        self.changes = []
        self.files = {}
        self.writes = []
        self.calls = []
        self.role = "admin"
        self.append(list(items), "Initial feed")

    def append(self, items, msg):
        raw = app.encode_feed({"schema": 1, "notices": items}) if isinstance(items, list) else items
        self.rev = "%040x" % (len(self.files) + 1)
        self.files[self.rev] = raw
        self.changes.insert(0, {"sha": self.rev, "commit": {"message": msg}})

    @property
    def items(self):
        return app.decode_feed(self.files[self.rev])["notices"]

    def __call__(self, path, payload=None):
        self.calls.append(path)
        if path == "collaborators/other-user/permission":
            return {"permission": self.role}
        if path == "git/ref/heads/iron-joker-notices":
            return {"ref": "refs/heads/iron-joker-notices", "object": {"type": "commit", "sha": self.rev}}
        if path.startswith("contents/android.json?ref="):
            rev = path.split("=")[1]
            raw = self.files[rev]
            return {"content": base64.encodebytes(raw).decode(), "size": len(raw),
                    "encoding": "base64", "path": "android.json", "sha": rev, "type": "file"}
        if path.startswith("commits?sha="):
            page = int(path.rsplit("=", 1)[1])
            return self.changes[(page-1)*100:page*100]
        if path == "contents/android.json" and payload is not None:
            assert payload["branch"] == "iron-joker-notices"
            assert payload["sha"] == self.rev
            self.writes.append(payload)
            self.append(base64.b64decode(payload["content"]), payload["message"])
            return {"commit": {"sha": self.rev}, "content": {"sha": self.rev, "path": "android.json"}}
        raise AssertionError(path)


class Tests(TestCase):
    def change(self, form, api=None, env=ENV):
        return app.manage(env, form, api=api or GitHub(), now=NOW)

    def denied(self, form, api=None, env=ENV):
        db = api or GitHub()
        count = len(db.writes)
        with self.assertRaises(app.Refused):
            self.change(form, db, env)
        self.assertEqual(count, len(db.writes))

    def test_owner_and_defaults(self):
        db = GitHub()
        summary = self.change(FORM, db)
        self.assertEqual(db.items, [SAMPLE])
        self.assertIn("7011", summary)
        self.assertIn("v0711-welcome", summary)
        self.assertEqual(len(db.writes), 1)
        self.assertNotIn(FORM["title"], db.writes[0]["message"])

    def test_admin_and_read_only_collaborators(self):
        env = dict(ENV, GITHUB_ACTOR="other-user", GITHUB_TRIGGERING_ACTOR="other-user")
        db = GitHub()
        for role in ("maintain", "write", "read", "none", None):
            db.role = role
            self.denied(FORM, db, env)
        db.role = "admin"
        self.change(FORM, db, env)
        self.assertEqual(db.items, [SAMPLE])

    def test_dispatch_only_from_main(self):
        for key, value in {
            "GITHUB_EVENT_NAME": "push", "GITHUB_ACTOR": "", "GITHUB_RUN_ATTEMPT": "2",
            "GITHUB_TRIGGERING_ACTOR": "other-user", "GITHUB_REF": "refs/heads/other",
            "GITHUB_REPOSITORY": "example/repo", "GITHUB_WORKFLOW_REF": "another.yml",
        }.items():
            with self.subTest(key=key):
                self.denied(FORM, env=dict(ENV, **{key: value}))

    def test_moscow_and_utc(self):
        n = app.publish_input(dict(FORM, start="2026-12-24 00:45", end="2027-01-01 00:00",
                                   versions="7011-7018", type="Обновление", **BUTTON), NOW)
        self.assertEqual(n["start"], "2026-12-23T21:45:00Z")
        self.assertEqual(n["end"], "2026-12-31T21:00:00Z")
        self.assertEqual((n["minCode"], n["maxCode"]), (7011, 7018))
        self.assertEqual(n["action"], BUTTON)
        self.assertEqual(n["type"], "update")
        self.assertEqual(app.publish_input(dict(FORM, start=SAMPLE["start"]), NOW), SAMPLE)
        for k in ("news", "maintenance", "tournament", "update"):
            self.assertEqual(app.publish_input(dict(FORM, type=k), NOW)["type"], k)

    def test_no_expired_publications(self):
        for bad in ("2026-13-30 23:10", "2026-12-23 11:30", "2027-01-01T00:00:00+03:00",
                    "01.01.2027", "2027-02-29 00:01", "2027-01-01T00:00:00.000Z"):
            self.denied(dict(FORM, end=bad))
        self.denied(dict(FORM, start="2027-01-01 00:00", end="2027-01-01 00:00"))
        self.denied(dict(FORM, start="2027-01-01 00:00", end="2026-12-31 23:59"))

    def test_new_first_take_down_and_no_id_reuse(self):
        db = GitHub([dict(SAMPLE, id="old")])
        self.change(FORM, db)
        self.assertEqual([x["id"] for x in db.items], [FORM["id"], "old"])
        self.denied(FORM, db)
        self.change({"operation": "Снять с публикации", "id": FORM["id"]}, db)
        self.assertEqual([x["id"] for x in db.items], ["old"])
        self.denied(dict(FORM, title="Исправление"), db)
        self.denied({"operation": "withdraw", "id": "missing"}, db)
        self.change({"operation": "remove", "id": "old"}, db)
        self.assertEqual(db.items, [])
        self.denied(dict(FORM, id="old"), db)

    def test_cleanup_preserves_future_and_active(self):
        old = dict(SAMPLE, id="retired", start="2025-01-01T00:00:00Z", end=SAMPLE["start"])
        future = dict(SAMPLE, id="future", start="2026-12-25T00:00:00Z")
        db = GitHub([old, SAMPLE, future])
        self.denied({"operation": "clear_expired", "id": "future"}, db)
        self.change({"operation": "Удалить истёкшие"}, db)
        self.assertEqual(db.items, [SAMPLE, future])
        self.denied(dict(FORM, id="retired"), db)
        self.change({"operation": "clear_expired"}, db)
        self.assertEqual(len(db.writes), 1)

    def test_manual_history_and_pagination(self):
        db = GitHub([SAMPLE])
        for _ in range(102):
            db.append([], "manual")
        self.denied(FORM, db)
        self.assertTrue(any("page=2" in c for c in db.calls))

    def test_caps(self):
        ok = dict(FORM, title="А"*80, body="Я"*440, id="j"*48, url=app.PREFIXES[0].ljust(320,"a"),
                  label="З"*32, versions="1-2147483647")
        self.change(ok)
        for key, bad in (("title", "🃏"*41), ("title", "я"*81), ("body", "ь"*441),
                         ("label", "ы"*33), ("id", "x"*49), ("url", ok["url"]+"z")):
            self.denied(dict(ok, **{key: bad}))
        db = GitHub([dict(SAMPLE, id=str(i)) for i in range(20)])
        self.denied(FORM, db)

    def test_raw_utf8_limit(self):
        empty = app.encode_feed({"schema": 1, "notices": []})
        app.decode_feed(empty.ljust(app.MAX_BYTES, b" "))
        with self.assertRaises(app.Refused):
            app.decode_feed(empty.ljust(app.MAX_BYTES+1, b" "))
        self.assertIn(FORM["title"].encode("utf-8"), app.encode_feed({"schema":1, "notices":[SAMPLE]}))

    def test_malformed_inputs_and_unsafe_text(self):
        for field, values in {
            "id": ("", "../etc", "-a", "д", "A", "a_b", "a\n"),
            "type": ("other", "warning"),
            "operation": ("rename", "", "publish\n"),
            "versions": ("0", "1-0", "7012-7011", "7.1.1", "01", "1-2147483648", "-1"),
            "body": ("", "  ", " a ", "<i>текст</i>", "\x00", "a\n::warning::", "a\rb",
                     "a\tb", "a\u202eb", "a\u2066b", "a\u061cb", "a\x7fb", "a\u0085b",
                     "a\ud800", "a\u200eb", "> привет", "[сайт](адрес)", "**текст**", "&lt;b&gt;",
                     "https://example.org", "www.example.org"),
        }.items():
            for bad in values:
                with self.subTest(field=field,bad=bad):
                    self.denied(dict(FORM, **{field:bad}))
        self.denied(dict(FORM, another="abc"))
        self.denied(dict(FORM, versions=7011))

    def test_action_whitelist(self):
        for prefix in app.PREFIXES:
            for suffix in ("", "download/", "tag/iron-joker-v0.7.11", "news/hello_world-v2.3~ok"):
                self.change(dict(FORM, label="Открыть", url=prefix+suffix))
            for suffix in ("/wrong", "a//b", ".", "..", "../a", "a/./b", "a/../b",
                           "%2e%2e/elsewhere", "?token=1", "#fragment", "folder\\file", "user@host", "a\n"):
                self.denied(dict(FORM, label="Открыть", url=prefix+suffix))
        for url in ("http://valdrmarr.github.io/iron-joker/", "https://valdrmarr.github.io/other/",
                    "https://a:b@github.com/valdrmarr/valdrmarr.github.io/releases/",
                    "https://github.com/valdrmarr/valdrmarr.github.io/issues/1",
                    "https://valdrmarr.github.io.example.org/iron-joker/", "javascript:alert(1)",
                    "https://valdrmarr.github.io:443/iron-joker/", "https://github.com.evil.invalid/"):
            self.denied(dict(FORM, label="Открыть", url=url))
        self.denied(dict(FORM, label="Нет адреса"))
        self.denied(dict(FORM, url=BUTTON["url"]))

    def test_broken_json_never_overwrites(self):
        for data in (b"\xff", b"{", b'{"schema":true,"notices":[]}', b'{"schema":1,"notices":{} }',
                     b'{"schema":1,"schema":1,"notices":[]}', b'{"schema":1,"notices":[],"x":1}',
                     json.dumps({"schema":1,"notices":[SAMPLE,SAMPLE]}).encode()):
            db=GitHub()
            db.files[db.rev]=data
            self.denied(FORM,db)
        for key, value in (("minCode", True), ("maxCode", 2.2), ("start","2026-12-23 11:30"),
                           ("action", {}), ("action", None), ("unknown", "field")):
            with self.assertRaises(app.Refused):
                app.validate_notice(dict(SAMPLE, **{key:value}))

    def test_concurrent_update_aborts(self):
        db = GitHub()
        def race(path, payload=None):
            response = db(path, payload)
            if path.startswith("commits?"):
                db.append([dict(SAMPLE, id="another")], "Manual change")
            return response
        with self.assertRaises(app.Refused):
            self.change(FORM, race)
        self.assertEqual(db.writes, [])

    def test_api_request_body_and_failure(self):
        fixture = {"branch":app.BRANCH, "message":"Информация", "sha":"a"*40, "content":"YWJj"}
        result = SimpleNamespace(returncode=0,stdout=b'{"ok":true}')
        with mock.patch.object(app.subprocess, "run", return_value=result) as run:
            self.assertTrue(app.github("contents/android.json", fixture)["ok"])
            cmd=run.call_args.args[0]
            self.assertIn("PUT",cmd)
            self.assertNotIn("Информация",cmd)
            self.assertEqual(json.loads(run.call_args.kwargs["input"]), fixture)
            self.assertFalse(run.call_args.kwargs.get("shell"))
            with self.assertRaises(app.Refused):
                app.github("contents/anything", fixture)
            run.return_value=SimpleNamespace(returncode=1,stderr=b"not for logs")
            with self.assertRaises(app.Refused) as error:
                app.github("contents/android.json", fixture)
            self.assertNotIn("not for logs", str(error.exception))

    def test_workflow_is_manual_and_fixed(self):
        src=(ROOT/".github/workflows/iron-joker-notices.yml").read_text()
        self.assertIn("workflow_dispatch:",src)
        self.assertNotIn("push:",src)
        self.assertNotIn("inputs.",src)
        self.assertIn("refs/heads/main",src)
        self.assertIn("persist-credentials: false",src)
        self.assertIn("cancel-in-progress: false",src)


if __name__ == "__main__":
    main()

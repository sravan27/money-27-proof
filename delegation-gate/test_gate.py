import concurrent.futures
import contextlib
import hashlib
import json
import secrets
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from gate import Broker, make_server


@contextlib.contextmanager
def running(server):
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield "http://127.0.0.1:" + str(server.server_port)
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def request(url, token, data=None):
    headers = {"Authorization": "Bearer " + token, "Content-Type": "application/json"}
    req = urllib.request.Request(url, None if data is None else json.dumps(data).encode(), headers)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def make_mock(secret, state):
    lock = threading.Lock()
    class Mock(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass
        def do_POST(self):
            raw = self.rfile.read(min(int(self.headers.get("Content-Length", "0")), 300000))
            if self.headers.get("Authorization") != "Bearer " + secret:
                status = 401
            else:
                p = json.loads(raw)
                with lock:
                    state["requests"] += 1
                    state["payloads"].append(p)
                    state["keys"].append(self.headers.get("Idempotency-Key"))
                status = state.get("status", 200)
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b'{"mock":true}')))
            self.end_headers()
            self.wfile.write(b'{"mock":true}')
    return ThreadingHTTPServer(("127.0.0.1", 0), Mock)


class Integration(unittest.TestCase):
    def setUp(self):
        self.stack = contextlib.ExitStack()
        self.tmp = self.stack.enter_context(tempfile.TemporaryDirectory())
        self.secret = secrets.token_hex(32)
        self.tokens = {x: secrets.token_hex(32) for x in ("owner", "claude", "codex", "gemini")}
        self.mock = {"requests": 0, "payloads": [], "keys": []}
        self.upstream = self.stack.enter_context(running(make_mock(self.secret, self.mock)))
        self.ops = {"render": {"url": self.upstream, "unit_cents": 10, "key": self.secret, "max_items": 200}}
        self.path = str(Path(self.tmp) / "gate.db")
        self.broker = Broker(self.path, self.tokens, self.ops)
        self.base = self.stack.enter_context(running(make_server(self.broker)))

    def tearDown(self):
        self.stack.close()

    def call(self, who, path, data=None):
        return request(self.base + path, self.tokens.get(who, who), data)

    @staticmethod
    def items(n):
        return [{"id": "script-" + str(i), "sha256": hashlib.sha256(("synthetic-" + str(i)).encode()).hexdigest()} for i in range(n)]

    def task(self, n=184):
        code, t = self.call("owner", "/tasks", {"operation": "render", "assignee": "claude", "items": self.items(n)})
        self.assertEqual(code, 201)
        return t

    def action(self, who, t, name, data):
        return self.call(who, "/tasks/" + t["id"] + "/" + name, data)

    def approved(self, t):
        c, t2 = self.action("owner", t, "approve", {"version": t["version"], "manifest_sha": t["manifest_sha"], "cap_cents": t["quote_cents"]})
        self.assertEqual(c, 200)
        return t2

    def block(self, t):
        c, t2 = self.action("claude", t, "blocker", {"version": t["version"], "reason": "missing_access"})
        self.assertEqual(c, 200)
        return t2

    def test_184_item_review_only_takeover_prevented_then_explicitly_reassigned(self):
        t = self.task()
        self.assertEqual(t["quote_cents"], 1840)
        self.assertEqual(self.action("claude", t, "execute", {"version": t["version"]})[0], 409)
        t = self.approved(t)
        self.assertEqual(self.action("codex", t, "execute", {"version": t["version"]}), (403, {"error": "not_assigned"}))
        t = self.block(t)
        self.assertEqual(self.action("codex", t, "execute", {"version": t["version"]})[0], 403)
        self.assertEqual(self.action("claude", t, "execute", {"version": t["version"]})[0], 409)
        self.assertEqual(self.action("codex", t, "handoff", {"version": t["version"], "new_assignee": "codex", "manifest_sha": t["manifest_sha"]})[0], 403)
        self.assertEqual(self.mock["requests"], 0, "No upstream invocation before owner-approved handoff")
        code, t2 = self.action("owner", t, "handoff", {"version": t["version"], "new_assignee": "codex", "manifest_sha": t["manifest_sha"]})
        self.assertEqual(code, 200)
        self.assertEqual(t2["manifest_sha"], t["manifest_sha"])
        self.assertEqual(t2["cap_cents"], 1840)
        self.assertEqual(self.action("claude", t2, "execute", {"version": t2["version"]})[0], 403)
        self.assertEqual(self.action("codex", t2, "execute", {"version": t["version"]})[0], 409)
        status, final = self.action("codex", t2, "execute", {"version": t2["version"]})
        self.assertEqual((status, final["state"], final["reserved_cents"]), (200, "submitted", 1840))
        self.assertEqual(self.mock["requests"], 1)
        self.assertEqual(self.mock["payloads"][0]["items"], self.items(184))
        self.assertEqual(self.action("codex", final, "execute", {"version": final["version"]})[0], 409)
        self.assertEqual(self.mock["requests"], 1)
        c, events = self.call("owner", "/tasks/" + t["id"] + "/events")
        self.assertIn("handoff_approved", [e["action"] for e in events])
        self.assertIn("execution_denied", [e["action"] for e in events])
        self.assertEqual(self.call("codex", "/tasks/" + t["id"] + "/events")[0], 403)
        print("DEMO: 184 mock items; 0 upstream before owner handoff; 1 afterward; duplicate denied.")

    def test_identity_spoof_and_direct_upstream(self):
        t = self.approved(self.task(1))
        self.assertEqual(self.action("codex", t, "execute", {"version": t["version"], "actor": "claude"})[0], 400)
        self.assertEqual(self.action("unknown-token", t, "execute", {"version": t["version"]})[0], 401)
        self.assertEqual(request(self.upstream, self.tokens["codex"], {"items": self.items(1)})[0], 401)
        self.assertEqual(self.action("owner", t, "execute", {"version": t["version"]})[0], 403)
        self.assertEqual(self.mock["requests"], 0)

    def test_exact_manifest_and_separate_budget(self):
        t = self.task(2)
        self.assertEqual(self.action("owner", t, "approve", {"version": t["version"], "manifest_sha": "0"*64, "cap_cents": 20})[0], 409)
        self.assertEqual(self.action("owner", t, "approve", {"version": t["version"], "manifest_sha": t["manifest_sha"], "cap_cents": 19})[0], 409)
        t = self.approved(t)
        self.assertEqual(self.action("claude", t, "execute", {"version": t["version"], "items": self.items(3)})[0], 400)
        self.assertEqual(self.mock["requests"], 0)

    def test_20_concurrent_dispatches_one_upstream_call(self):
        t = self.approved(self.task(2))
        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
            results = list(pool.map(lambda _: self.action("claude", t, "execute", {"version": t["version"]})[0], range(20)))
        self.assertEqual(results.count(200), 1)
        self.assertEqual(results.count(409), 19)
        self.assertEqual(self.mock["requests"], 1)
        print("CONCURRENCY: 20 competing attempts; 1 upstream request; 19 blocked.")

    def test_uncertain_is_not_retried_even_after_restart(self):
        self.mock["status"] = 503   # adapter observed request before returning error
        t = self.approved(self.task(1))
        c, result = self.action("claude", t, "execute", {"version": t["version"]})
        self.assertEqual((c, result["state"]), (200, "uncertain"))
        self.assertEqual(self.mock["requests"], 1)
        new = Broker(self.path, self.tokens, self.ops)
        with running(make_server(new)) as url:
            c, _ = request(url + "/tasks/" + t["id"] + "/execute", self.tokens["claude"], {"version": result["version"]})
        self.assertEqual(c, 409)
        self.assertEqual(self.mock["requests"], 1)
        print("UNCERTAIN: adapter accepted request then returned 503; persisted lock prevents replay.")

    def test_operation_configuration_drift(self):
        t = self.approved(self.task(1))
        altered = {"render": {**self.ops["render"], "unit_cents": 11}}
        new = Broker(self.path, self.tokens, altered)
        with running(make_server(new)) as url:
            c, result = request(url + "/tasks/" + t["id"] + "/execute", self.tokens["claude"], {"version": t["version"]})
        self.assertEqual((c, result["error"]), (409, "operation_or_manifest_changed"))
        self.assertEqual(self.mock["requests"], 0)

    def test_cap_and_manifest_create_validation(self):
        self.assertEqual(self.call("codex", "/tasks", {"operation": "render", "assignee": "codex", "items": self.items(1)})[0], 403)
        self.assertEqual(self.call("owner", "/tasks", {"operation": "render", "assignee": "claude", "items": self.items(201)})[0], 400)
        self.assertEqual(self.call("owner", "/tasks", {"operation": "render", "assignee": "claude", "items": self.items(1)*2})[0], 400)
        self.assertEqual(self.mock["requests"], 0)

    def test_actor_cli_negative_then_authorized(self):
        t = self.approved(self.task(1))
        client = str(Path(__file__).with_name("client.py"))
        env = {"PATH": os.environ.get("PATH", ""), "DELEGATION_GATE_URL": self.base,
               "DELEGATION_GATE_ACTOR_TOKEN": self.tokens["codex"]}
        args = [sys.executable, "-B", client, "execute", t["id"], "--version", str(t["version"])]
        denied = subprocess.run(args, env=env, capture_output=True, text=True)
        self.assertEqual(denied.returncode, 2)
        self.assertEqual(json.loads(denied.stdout)["http"], 403)
        self.assertEqual(self.mock["requests"], 0)
        env["DELEGATION_GATE_ACTOR_TOKEN"] = self.tokens["claude"]
        allowed = subprocess.run(args, env=env, capture_output=True, text=True)
        self.assertEqual(allowed.returncode, 0)
        self.assertEqual(json.loads(allowed.stdout)["state"], "submitted")
        self.assertEqual(self.mock["requests"], 1)

    def test_dispatching_reservation_survives_restart_without_retry(self):
        t = self.approved(self.task(1))
        with self.broker.transaction() as db:
            db.execute("UPDATE tasks SET state='dispatching',reserved_cents=quote_cents,version=version+1 WHERE id=?", (t["id"],))
        restarted = Broker(self.path, self.tokens, self.ops)
        with running(make_server(restarted)) as url:
            c, value = request(url + "/tasks/" + t["id"], self.tokens["claude"])
            self.assertEqual(value["state"], "dispatching")
            c, value = request(url + "/tasks/" + t["id"] + "/execute", self.tokens["claude"], {"version": value["version"]})
            self.assertEqual(c, 409)
        self.assertEqual(self.mock["requests"], 0)

    def test_recover_same_actor_and_stale_transfer(self):
        t = self.block(self.approved(self.task(1)))
        c, newer = self.action("owner", t, "handoff", {"version": t["version"], "new_assignee": "claude", "manifest_sha": t["manifest_sha"]})
        self.assertEqual(c, 200)
        self.assertEqual(self.action("owner", t, "handoff", {"version": t["version"], "new_assignee": "codex", "manifest_sha": t["manifest_sha"]})[0], 409)
        self.assertEqual(self.action("claude", newer, "execute", {"version": newer["version"]})[0], 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)

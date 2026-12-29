"""Standalone smoke demonstration: actual broker and mock adapter in separate processes.
Only the mock/owner controller sees the synthetic upstream secret. The actor client receives its own token.
Processes run as the same OS user; this is not an OS privilege boundary. No real provider calls.
"""
import hashlib
import json
import os
import secrets
import subprocess
import sys
import tempfile
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent


def req(base, token, path, data=None):
    u = urllib.request.Request(base + path, None if data is None else json.dumps(data).encode(),
                               {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(u, timeout=7) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def mock():
    expected = os.environ["MOCK_TOKEN"]
    counter = 0
    class Mock(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass
        def respond(self, state, body):
            self.send_response(state)
            self.send_header("Content-Type", "application/json")
            raw = json.dumps(body).encode()
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
        def do_GET(self):
            if self.path != "/stats" or self.headers.get("Authorization") != "Bearer " + expected:
                return self.respond(401, {"error": "unauthenticated"})
            return self.respond(200, {"requests": counter})
        def do_POST(self):
            nonlocal counter
            raw = self.rfile.read(min(int(self.headers.get("Content-Length", "0")), 300000))
            if self.headers.get("Authorization") != "Bearer " + expected:
                return self.respond(401, {"error": "unauthenticated"})
            _data = json.loads(raw)
            counter += 1
            self.respond(200, {"simulated": True})
    server = ThreadingHTTPServer(("127.0.0.1", 0), Mock)
    print("LISTENING " + str(server.server_port), flush=True)
    server.serve_forever()


def actor():
    command = json.load(sys.stdin)
    code, body = req(command["base"], os.environ["ACTOR_TOKEN"], command["path"], command.get("data"))
    print(json.dumps({"status": code, "body": body}))


def demo():
    tokens = {k: secrets.token_hex(32) for k in ("owner", "claude", "codex")}
    secret = secrets.token_hex(32)
    # Strip inherited app and provider credentials from both mock and actor envs.
    basic = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "SYSTEMROOT") if k in os.environ}
    procs = []
    def start(script, env, more=()):
        p = subprocess.Popen([sys.executable, "-B", str(HERE / script), *more], env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        procs.append(p)
        line = p.stdout.readline().strip()
        assert line.startswith("LISTENING "), "could not start local process"
        return "http://127.0.0.1:" + line.split()[1]
    def worker(name, base, path, data=None):
        payload = {"base": base, "path": path, "data": data}
        p = subprocess.run([sys.executable, "-B", str(HERE / "demo.py"), "--actor"],
                           env={**basic, "ACTOR_TOKEN": tokens[name]}, input=json.dumps(payload), capture_output=True, text=True, check=True)
        return json.loads(p.stdout)
    try:
        with tempfile.TemporaryDirectory() as directory:
            upstream = start("demo.py", {**basic, "MOCK_TOKEN": secret}, ("--mock",))
            config = Path(directory) / "config.json"
            fd = os.open(config, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            with os.fdopen(fd, "w") as f:
                json.dump({"principals": tokens, "operations": {"render": {"url": upstream, "unit_cents": 10,
                          "key": secret, "max_items": 200}}}, f)
            base = start("gate.py", basic, ("--db", str(Path(directory) / "gate.db"), "--port", "0", "--config", str(config)))
            items = [{"id": "script-%03d" % i, "sha256": hashlib.sha256(("synthetic-" + str(i)).encode()).hexdigest()} for i in range(184)]
            status, t = req(base, tokens["owner"], "/tasks", {"operation": "render", "assignee": "claude", "items": items})
            assert status == 201
            task = "/tasks/" + t["id"]
            status, t = req(base, tokens["owner"], task + "/approve", {"version": t["version"], "manifest_sha": t["manifest_sha"], "cap_cents": 1840})
            assert status == 200
            first = worker("codex", base, task + "/execute", {"version": t["version"]})
            assert first["status"] == 403
            b = worker("claude", base, task + "/blocker", {"version": t["version"], "reason": "missing_access"})
            assert b["status"] == 200
            t = b["body"]
            denied = worker("codex", base, task + "/execute", {"version": t["version"]})
            direct = worker("codex", upstream, "/", {"items": items[:1]})
            before = req(upstream, secret, "/stats")[1]["requests"]
            assert denied["status"] == 403 and direct["status"] == 401 and before == 0
            status, t = req(base, tokens["owner"], task + "/handoff", {"version": t["version"], "new_assignee": "codex", "manifest_sha": t["manifest_sha"]})
            assert status == 200
            old = worker("claude", base, task + "/execute", {"version": t["version"]})
            allowed = worker("codex", base, task + "/execute", {"version": t["version"]})
            assert old["status"] == 403 and allowed["status"] == 200 and allowed["body"]["state"] == "submitted"
            replay = worker("codex", base, task + "/execute", {"version": allowed["body"]["version"]})
            after = req(upstream, secret, "/stats")[1]["requests"]
            assert replay["status"] == 409 and after == 1
            print(json.dumps({"synthetic_demo": True, "items": 184, "mock_quote_cents": 1840, "mock_only": True,
                              "reviewer_before_blocker_http": first["status"], "reviewer_after_blocker_http": denied["status"],
                              "direct_upstream_with_actor_key_http": direct["status"], "upstream_requests_before_handoff": before,
                              "former_assignee_http": old["status"], "authorized_after_handoff_http": allowed["status"],
                              "replay_http": replay["status"], "upstream_requests_final": after,
                              "isolation": "separate processes, same OS UID; not a sandbox or production deployment"}, indent=2))
    finally:
        for p in reversed(procs):
            p.terminate()
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


if __name__ == "__main__":
    if "--mock" in sys.argv:
        mock()
    elif "--actor" in sys.argv:
        actor()
    else:
        demo()

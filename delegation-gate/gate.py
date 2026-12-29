"""Delegation Gate: deny an unassigned principal before dispatching an approved paid action.
Prototype for a dedicated broker process; not a same-UID sandbox or provider billing oracle.
Only a fixed, configured upstream adapter is reachable. No agent-provided URLs/commands.
"""
import argparse
import contextlib
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_BODY = 300_000
NAME = re.compile(r"^[a-z][a-z0-9_-]{0,39}$")
DIGEST = re.compile(r"^[a-f0-9]{64}$")
ITEM = re.compile(r"^[A-Za-z0-9._-]{1,100}$")


class Denied(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


def require(cond, status, code):
    if not cond:
        raise Denied(status, code)


def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False)


def sha(data):
    return hashlib.sha256(canonical(data).encode()).hexdigest()


def exact(data, keys):
    require(isinstance(data, dict) and set(data) == set(keys), 400, "unexpected_request_fields")


def integer(value):
    return type(value) is int and 0 <= value <= 100_000_000


def parse_json(raw):
    def strict(pairs):
        out = {}
        for k, v in pairs:
            if k in out:
                raise ValueError("duplicate JSON key")
            out[k] = v
        return out
    return json.loads(raw, object_pairs_hook=strict, parse_constant=lambda _: (_ for _ in ()).throw(ValueError("non-finite")))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Broker:
    def __init__(self, path, principals, operations):
        # Principal tokens and provider credentials belong only to the broker process.
        # In production use isolated OS users/containers and secret injection, not a shared UID.
        require(isinstance(principals, dict) and "owner" in principals, 400, "missing_owner")
        require(all(NAME.fullmatch(k) and isinstance(v, str) and len(v) >= 32 for k, v in principals.items()), 400, "invalid_principal_config")
        require(len(set(principals.values())) == len(principals), 400, "duplicate_principal_tokens")
        self.auth = {name: hashlib.sha256(token.encode()).digest() for name, token in principals.items()}
        self.ops = {}
        for name, op in operations.items():
            exact(op, {"url", "unit_cents", "key", "max_items"})
            u = urllib.parse.urlsplit(op["url"])
            require(NAME.fullmatch(name) and not u.username and not u.password and not u.fragment and
                    (u.scheme == "https" or (u.scheme == "http" and u.hostname in {"127.0.0.1", "::1"})) and
                    bool(u.hostname) and integer(op["unit_cents"]) and integer(op["max_items"]) and 1 <= op["max_items"] <= 1000 and
                    isinstance(op["key"], str) and len(op["key"]) >= 16, 400, "invalid_operation_config")
            self.ops[name] = {**op, "fingerprint": sha({"url": op["url"], "unit_cents": op["unit_cents"], "max_items": op["max_items"]})}
        self.path = path
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        with self.transaction() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS tasks (
              id TEXT PRIMARY KEY, operation TEXT NOT NULL, config_sha TEXT NOT NULL,
              manifest TEXT NOT NULL, manifest_sha TEXT NOT NULL, assignee TEXT NOT NULL,
              quote_cents INTEGER NOT NULL, cap_cents INTEGER, state TEXT NOT NULL, version INTEGER NOT NULL,
              reserved_cents INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS events (
              seq INTEGER PRIMARY KEY, task_id TEXT NOT NULL, at INTEGER NOT NULL,
              principal TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL
            );
            """)

    @contextlib.contextmanager
    def transaction(self):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            if db.in_transaction:
                db.commit()
        except BaseException:
            if db.in_transaction:
                db.rollback()
            raise
        finally:
            db.close()

    def authenticate(self, header):
        require(isinstance(header, str) and header.startswith("Bearer ") and len(header) <= 1000, 401, "authentication_required")
        got = hashlib.sha256(header[7:].encode()).digest()
        found = None
        for name, digest in self.auth.items():
            if hmac.compare_digest(got, digest):
                found = name
        require(found is not None, 401, "invalid_credential")
        return found

    @staticmethod
    def event(db, task, principal, action, detail=""):
        db.execute("INSERT INTO events(task_id,at,principal,action,detail) VALUES (?,?,?,?,?)",
                   (task, int(time.time()), principal, action, detail))

    @staticmethod
    def row(db, task):
        r = db.execute("SELECT * FROM tasks WHERE id=?", (task,)).fetchone()
        require(r is not None, 404, "unknown_task")
        return r

    @staticmethod
    def summary(r):
        return {k: r[k] for k in ("id", "operation", "manifest_sha", "assignee", "quote_cents", "cap_cents",
                "state", "version", "reserved_cents")}

    def known_actor(self, value):
        return type(value) is str and value != "owner" and value in self.auth

    def create(self, principal, data):
        require(principal == "owner", 403, "owner_only")
        exact(data, {"operation", "assignee", "items"})
        op = self.ops.get(data["operation"]) if isinstance(data["operation"], str) else None
        require(op is not None and self.known_actor(data["assignee"]), 400, "invalid_operation_or_actor")
        items = data["items"]
        require(isinstance(items, list) and 0 < len(items) <= op["max_items"], 400, "invalid_item_count")
        names = set()
        for item in items:
            exact(item, {"id", "sha256"})
            require(isinstance(item["id"], str) and ITEM.fullmatch(item["id"]) and item["id"] not in names and
                    isinstance(item["sha256"], str) and DIGEST.fullmatch(item["sha256"]), 400, "invalid_item")
            names.add(item["id"])
        quote = len(items) * op["unit_cents"]
        require(integer(quote), 400, "quote_out_of_range")
        manifest = {"operation": data["operation"], "items": items, "config_sha": op["fingerprint"], "quote_cents": quote}
        digest = sha(manifest)
        task = uuid.uuid4().hex
        with self.transaction() as db:
            db.execute("INSERT INTO tasks(id,operation,config_sha,manifest,manifest_sha,assignee,quote_cents,state,version) VALUES(?,?,?,?,?,?,?,?,?)",
                       (task, data["operation"], op["fingerprint"], canonical(manifest), digest, data["assignee"], quote, "draft", 1))
            self.event(db, task, principal, "assignment_created")
            return self.summary(self.row(db, task))

    def get(self, principal, task, events=False):
        if events:
            require(principal == "owner", 403, "owner_only")
        with self.transaction() as db:
            r = self.row(db, task)
            if events:
                return [dict(e) for e in db.execute("SELECT seq,at,principal,action,detail FROM events WHERE task_id=? ORDER BY seq", (task,))]
            return self.summary(r)

    def approve(self, principal, task, data):
        require(principal == "owner", 403, "owner_only")
        exact(data, {"version", "manifest_sha", "cap_cents"})
        with self.transaction() as db:
            r = self.row(db, task)
            require(type(data["version"]) is int and r["version"] == data["version"] and r["state"] == "draft", 409, "stale_or_not_draft")
            require(data["manifest_sha"] == r["manifest_sha"], 409, "manifest_mismatch")
            require(integer(data["cap_cents"]) and data["cap_cents"] >= r["quote_cents"], 409, "cap_below_quote")
            db.execute("UPDATE tasks SET cap_cents=?,state='ready',version=version+1 WHERE id=?", (data["cap_cents"], task))
            self.event(db, task, principal, "spend_approved", str(data["cap_cents"]))
            return self.summary(self.row(db, task))

    def blocker(self, principal, task, data):
        exact(data, {"version", "reason"})
        require(data["reason"] in ("missing_access", "missing_capability", "ambiguous_scope", "other"), 400, "invalid_reason")
        with self.transaction() as db:
            r = self.row(db, task)
            require(principal == r["assignee"], 403, "not_assigned")
            require(type(data["version"]) is int and data["version"] == r["version"] and r["state"] == "ready", 409, "stale_or_not_ready")
            db.execute("UPDATE tasks SET state='blocked',version=version+1 WHERE id=?", (task,))
            self.event(db, task, principal, "blocked", data["reason"])
            return self.summary(self.row(db, task))

    def handoff(self, principal, task, data):
        require(principal == "owner", 403, "owner_only")
        exact(data, {"version", "new_assignee", "manifest_sha"})
        require(self.known_actor(data["new_assignee"]), 400, "invalid_actor")
        with self.transaction() as db:
            r = self.row(db, task)
            require(type(data["version"]) is int and data["version"] == r["version"] and r["state"] == "blocked", 409, "stale_or_not_blocked")
            require(data["manifest_sha"] == r["manifest_sha"] and r["cap_cents"] is not None, 409, "manifest_or_spend_not_approved")
            db.execute("UPDATE tasks SET assignee=?,state='ready',version=version+1 WHERE id=?", (data["new_assignee"], task))
            self.event(db, task, principal, "handoff_approved", r["assignee"] + "->" + data["new_assignee"])
            return self.summary(self.row(db, task))

    def execute(self, principal, task, data):
        exact(data, {"version"})
        denied = None
        with self.transaction() as db:
            r = self.row(db, task)
            op = self.ops.get(r["operation"])
            # Denial events commit even when we return a 4xx. No upstream call on any denial.
            if principal != r["assignee"]:
                denied = (403, "not_assigned")
            elif type(data["version"]) is not int or r["version"] != data["version"]:
                denied = (409, "stale_assignment_version")
            elif r["state"] != "ready":
                denied = (409, "not_ready")
            elif r["cap_cents"] is None or r["quote_cents"] > r["cap_cents"]:
                denied = (409, "spend_not_approved")
            elif not op or op["fingerprint"] != r["config_sha"] or sha(json.loads(r["manifest"])) != r["manifest_sha"]:
                denied = (409, "operation_or_manifest_changed")
            if denied:
                self.event(db, task, principal, "execution_denied", denied[1])
            else:
                # Reservation commits before the network request; a crash leaves dispatching locked.
                db.execute("UPDATE tasks SET state='dispatching',reserved_cents=quote_cents,version=version+1 WHERE id=?", (task,))
                self.event(db, task, principal, "dispatch_reserved", str(r["quote_cents"]))
                manifest = json.loads(r["manifest"])
                proposal = {"task_id": task, "manifest_sha": r["manifest_sha"], "operation": r["operation"], "items": manifest["items"],
                            "approved_max_cents": r["cap_cents"], "quoted_cents": r["quote_cents"]}
                endpoint, credential = op["url"], op["key"]
        if denied:
            raise Denied(*denied)
        status = "uncertain"
        try:
            req = urllib.request.Request(endpoint, canonical(proposal).encode(), {
                "Content-Type": "application/json", "Authorization": "Bearer " + credential,
                "Idempotency-Key": task + ":" + proposal["manifest_sha"]}, method="POST")
            with self.opener.open(req, timeout=5) as resp:
                if 200 <= resp.status < 300:
                    status = "submitted"  # accepted by adapter, not completion or actual bill
        except Exception:
            pass  # no retry; failures can hide an upstream side effect
        with self.transaction() as db:
            db.execute("UPDATE tasks SET state=?,version=version+1 WHERE id=? AND state='dispatching'", (status, task))
            self.event(db, task, principal, "adapter_" + status)
            return self.summary(self.row(db, task))


def make_server(broker, port=0):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass
        def reply(self, status, value):
            raw = canonical(value).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
        def do_GET(self):
            self.handle_request("GET")
        def do_POST(self):
            self.handle_request("POST")
        def handle_request(self, method):
            try:
                principal = broker.authenticate(self.headers.get("Authorization"))
                parts = self.path.strip("/").split("/")
                data = None
                if method == "POST":
                    require(self.headers.get_content_type() == "application/json", 415, "json_required")
                    try:
                        length = int(self.headers.get("Content-Length", "-1"))
                        require(0 < length <= MAX_BODY, 413, "invalid_body_length")
                        raw = self.rfile.read(length)
                        require(len(raw) == length, 400, "incomplete_body")
                        data = parse_json(raw)
                    except (ValueError, UnicodeError):
                        raise Denied(400, "invalid_json")
                if method == "POST" and parts == ["tasks"]:
                    self.reply(201, broker.create(principal, data))
                elif len(parts) in (2, 3) and parts[0] == "tasks" and re.fullmatch(r"[0-9a-f]{32}", parts[1]):
                    task = parts[1]
                    if method == "GET" and len(parts) in (2, 3) and (len(parts) == 2 or parts[2] == "events"):
                        self.reply(200, broker.get(principal, task, len(parts) == 3))
                    elif method == "POST" and len(parts) == 3 and parts[2] in ("approve", "blocker", "handoff", "execute"):
                        self.reply(200, getattr(broker, parts[2])(principal, task, data))
                    else:
                        raise Denied(404, "unknown_route")
                else:
                    raise Denied(404, "unknown_route")
            except Denied as exc:
                self.reply(exc.status, {"error": exc.code})
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception:
                self.reply(500, {"error": "internal_error"})
    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", required=True)
    parser.add_argument("--port", type=int, default=8788)
    parser.add_argument("--config", required=True, help="Owner-protected JSON config containing principals and operations")
    args = parser.parse_args()
    os.umask(0o077)
    if os.path.exists(args.db):
        require(os.stat(args.db).st_mode & 0o077 == 0, 400, "database_file_permissions_must_be_0600")
    st = os.stat(args.config)
    require(st.st_mode & 0o077 == 0, 400, "config_file_permissions_must_be_0600")
    with open(args.config) as f:
        config = json.load(f)
    exact(config, {"principals", "operations"})
    b = Broker(args.db, config["principals"], config["operations"])
    server = make_server(b, args.port)
    print("LISTENING " + str(server.server_port), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()

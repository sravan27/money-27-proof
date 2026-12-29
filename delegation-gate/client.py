"""Agent-facing CLI: use only the actor token, never the upstream credential or owner token."""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["status", "execute", "blocker"])
    parser.add_argument("task_id")
    parser.add_argument("--version", type=int)
    parser.add_argument("--reason", choices=["missing_access", "missing_capability", "ambiguous_scope", "other"])
    a = parser.parse_args()
    base, token = os.environ.get("DELEGATION_GATE_URL", ""), os.environ.get("DELEGATION_GATE_ACTOR_TOKEN", "")
    if not re.fullmatch(r"http://127\.0\.0\.1:[1-9][0-9]{0,4}", base) or not token or not re.fullmatch(r"[0-9a-f]{32}", a.task_id):
        parser.error("set local broker URL and actor token; provide a valid task ID")
    body = None
    path = "/tasks/" + a.task_id
    if a.action != "status":
        if a.version is None or a.version < 1:
            parser.error("explicit --version required")
        data = {"version": a.version}
        if a.action == "blocker":
            if not a.reason:
                parser.error("--reason required")
            data["reason"] = a.reason
        body = json.dumps(data).encode()
        path += "/" + a.action
    req = urllib.request.Request(base + path, body, {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with opener.open(req, timeout=10) as r:
            print(json.dumps(json.loads(r.read()), indent=2))
    except urllib.error.HTTPError as e:
        print(json.dumps({"http": e.code, "result": json.loads(e.read())}))
        return 2
    except Exception:
        print(json.dumps({"error": "broker_unreachable_or_result_unknown", "retry": "inspect task state; do not repeat paid dispatch"}))
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""The page's local web server. It answers only this computer and only its own page."""
import base64, json, os, re, secrets, shutil, socket, subprocess, sys, threading, time, webbrowser
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from . import engine, store
from .runner import Runner, lane, open_questions, sentence

WEB = Path(__file__).resolve().parent / "web"
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png"}
TOKEN = secrets.token_hex(16)
FIELDS = ["linkedin", "github", "website", "phone", "city", "needs_sponsorship", "weekly_goal"]
RUN = Runner()
PORT = 0
SEEN = time.time()


def snapshot():
    answers, log, prof = store.answers(), store.events(), store.profile()
    out, need = [], {}
    for r in store.roles():
        todo = open_questions(r, answers) if r["stage"] == "shortlist" and r["form"] == "questions" else []
        ln = lane(r, answers) if r["stage"] == "shortlist" else ""
        why = ""
        if ln == "yours":
            site = engine.board(r["url"])
            why = f"Apply on {site} yourself" if site else sentence(r["why"]) if r["why"] else "The bot can't send forms on this site" if "://" in r["url"] else "No link saved for this one"
        elif ln == "open" and r["form"] == "questions":
            why = "Your answers are saved. Fill it in again."
        elif ln == "open":
            why = r["why"]
        out.append({**{k: v for k, v in r.items() if k != "missing"}, "lane": ln, "why": why, "board": engine.board(r["url"]), "source": r.get("source") or engine.board(r["url"]), "auto": engine.reachable(r["url"]), "asks": len(todo), "log": log.get(r["url"], [])[:40]})
        for k in todo:
            n = need.setdefault(k, dict(jobs=[], rejected=""))
            n["jobs"].append(r["company"])
            n["rejected"] = n["rejected"] or next((m["rejected"] for m in r["missing"] if m["key"] == k), "")
    qs = []
    for k, v in answers.items():
        if engine.unreadable(v["question"]) or engine.agreement(v["question"]) or (k not in need and not v["answer"]):
            continue
        opts = [o for o in v["options"] if not re.match(r"select", o, re.I)]
        only = k.startswith(v["company"] + " | ")
        qs.append(dict(key=k, question=v["question"], answer=v["answer"], options=opts, url=v["url"], company=v["company"], only=only,
                       many=v.get("kind") == "checkbox" and len(opts) > 1 and opts != ["Yes", "No"],
                       long=v.get("kind") == "textarea" or (not v.get("kind") and not opts and only),
                       waiting=k in need, unlocks=sorted(set(need.get(k, {}).get("jobs", []))), rejected=need.get(k, {}).get("rejected", "")))
    today = date.today().isoformat()
    cfg = prof["search"]
    extra = store.meta()
    return dict(todos=store.todos(), notes=extra.get("notes", ""), look=json.loads(extra.get("look", "{}")), roles=out, questions=qs, run=RUN.view(), profile={f: prof.get(f, "") for f in FIELDS}, resumes=store.resumes(), today=today,
                name=prof["first_name"], fullname=prof["full_name"], limit=cfg.get("max_auto_per_day", 10), sent_today=sum(r["sent_on"] == today for r in out), per_company=cfg.get("max_per_company", 3))


def act(path, d):
    """Do one thing the page asked for. Returns an error message, or nothing."""
    if path == "run":
        if d["kind"] not in ("find", "fill", "send", "together"):
            return "Unknown action"
        p = store.profile()
        if d["kind"] != "find" and not (p["full_name"] and p["email"] and p["resumes"]):
            return "First add your name and email to data/profile.json, and a resume under Settings."
        if d["kind"] == "send" and not store.profile()["needs_sponsorship"]:
            return "First answer the visa sponsorship question under Settings."
        return RUN.start(d["kind"], d.get("urls") or [])
    if path == "stop":
        RUN.stop = True
    elif path == "reply":
        if d["reply"] in ("applied", "later", "again", "check"):
            RUN.reply = d["reply"]
    elif path == "move":
        store.move(d["url"], d["stage"])
    elif path == "edit":
        kw = {k: str(d[k])[:5000] for k in ("memo", "due", "due_what", "resume") if k in d}
        if kw.get("due"):
            date.fromisoformat(kw["due"])
        if "resume" in kw:
            if kw["resume"] not in store.profile()["resumes"]:
                return "That resume isn't there"
            kw.update(form="", why="", missing=[])
        store.update(d["url"], **kw)
    elif path == "add":
        url = d["url"].strip()
        if not re.match(r"https?://[^\s/]+\.[^\s]+", url):
            return "Paste the full link, starting with https://"
        if not d["company"].strip() or not d["title"].strip():
            return "Add the company and the role."
        if store.role(url):
            return "That link is already in your list."
        store.put(store.blank(url=url, company=d["company"].strip(), title=d["title"].strip(), location=d.get("location", "").strip(), stage="shortlist",
                              score=8, mine=True, resume=store.choose_resume(d["company"], d["title"])))
        store.note(url, "Added by you")
    elif path == "resume":
        key = store.add_resume(d["name"], d["file"], base64.b64decode(d["data"]))
        if d.get("url") and store.role(d["url"]):
            store.update(d["url"], resume=key, form="", why="", missing=[])
    elif path == "bring":
        store.bring(d["items"])
    elif path == "relink":
        url = d["to"].strip()
        if not re.match(r"https?://[^\s/]+\.[^\s]+", url):
            return "Paste the full link, starting with https://"
        if store.role(url):
            return "That link is already in your list."
        store.rekey(d["url"], url)
    elif path == "answer":
        a = store.answers().get(d["key"])
        if not a:
            return "That question is gone. Reload the page."
        changed = a["answer"] and a["answer"] != d["answer"].strip()
        a["answer"] = d["answer"].strip()
        store.put_answer(d["key"], a)
        if changed:   # forms filled with the old answer have to be filled in again
            for r in store.roles():
                if r["stage"] == "shortlist" and r["form"] == "ready":
                    store.update(r["url"], form="", why="An answer changed, so fill it in again")
    elif path == "profile":
        p = store.profile()
        for k in FIELDS:
            if k in d:
                p[k] = max(1, min(50, int(d[k] or 10))) if k == "weekly_goal" else str(d[k]).strip()
        store.save_profile(p)
    elif path == "did":   # a reminder was dealt with
        x = store.role(d["url"])
        if x and x["due"]:
            store.update(d["url"], f"Done: {x['due_what'] or 'Reminder'}", due="", due_what="")
    elif path == "todo":
        if "id" not in d:
            if not d["text"].strip():
                return "Write the task first."
            store.add_todo(d["text"].strip(), d.get("url", ""), d.get("day", ""))
        elif d.get("remove"):
            store.run("delete from todos where id=?", (d["id"],))
        else:
            if "done" in d:
                store.run("update todos set done=? where id=?", (date.today().isoformat() if d["done"] else "", d["id"]))
            if "day" in d:
                store.run("update todos set day=? where id=?", (d["day"] and date.fromisoformat(d["day"]).isoformat(), d["id"]))
    elif path == "prep":
        store.add_prep(d["url"])
    elif path == "meta":
        if d["key"] not in ("notes", "look"):
            return "Unknown setting"
        store.set_meta(d["key"], json.dumps(d["value"]) if d["key"] == "look" else str(d["value"])[:200000])
    elif path == "quit":
        threading.Timer(0.5, lambda: os._exit(0)).start()
    else:
        return "Not found"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def out(self, code, body, kind="application/json"):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        for k, v in (("Content-Type", kind), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"), ("X-Frame-Options", "DENY"), ("X-Content-Type-Options", "nosniff")):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        return self.headers.get("Host", "") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def do_GET(self):
        global SEEN
        path = unquote(urlparse(self.path).path)
        if not self.local():
            return self.out(403, dict(error="Not allowed"))
        if path == "/hello":
            return self.out(200, dict(app="internship-hq"))
        if path.startswith("/pictures/"):
            f = engine.SHOTS / Path(path).name
            return self.out(200, f.read_bytes(), "image/png") if f.suffix == ".png" and f.is_file() else self.out(404, dict(error="No picture"))
        if path.startswith("/resume/"):
            f = store.profile()["resumes"].get(path.split("/")[-1])
            return self.out(200, (engine.DATA / f).read_bytes(), "application/pdf") if f and (engine.DATA / f).is_file() else self.out(404, dict(error="No resume"))
        if path == "/api/state":
            if self.headers.get("X-Token") != TOKEN:
                return self.out(403, dict(error="The app restarted. Reload this page."))
            SEEN = time.time()
            return self.out(200, snapshot())
        f = WEB / ("index.html" if path == "/" else Path(path).name)
        if f.suffix in TYPES and f.is_file():
            return self.out(200, f.read_bytes().replace(b"__TOKEN__", TOKEN.encode()), TYPES[f.suffix])
        self.out(404, dict(error="Not found"))

    def do_POST(self):
        if not self.local() or self.headers.get("X-Token") != TOKEN:
            return self.out(403, dict(error="The app restarted. Reload this page."))
        try:
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            if self.path == "/api/read":   # only reads the file. Nothing is saved until you choose.
                return self.out(200, dict(rows=store.read_export(data["name"], base64.b64decode(data["data"]))))
            error = act(urlparse(self.path).path.replace("/api/", "", 1), data)
        except Exception as e:
            error = f"That didn't work ({e or type(e).__name__})"
        self.out(400 if error else 200, dict(error=error) if error else snapshot())


def running(port):
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/hello", timeout=1) as r:
            return json.load(r).get("app") == "internship-hq"
    except Exception:
        return False


def show(link):
    """Open in its own window with Chrome if possible, otherwise in the normal browser."""
    if os.environ.get("HQ_QUIET"):
        return
    if sys.platform == "darwin" and Path("/Applications/Google Chrome.app").exists():
        if subprocess.run(["open", "-na", "Google Chrome", "--args", f"--app={link}", "--window-size=1320,860"]).returncode == 0:
            return
    webbrowser.open(link)


def idle():
    """Close by itself when the page has been shut for 20 minutes and nothing is running."""
    while True:
        time.sleep(60)
        if time.time() - SEEN > 1200 and not RUN.kind:
            os._exit(0)


def main():
    global PORT
    if not (engine.DATA / "profile.json").exists():
        starter = Path(__file__).resolve().parent.parent / "starter"
        starter = starter if starter.exists() else starter.with_name("starter.example")
        engine.DATA.mkdir(parents=True, exist_ok=True)
        shutil.copytree(starter, engine.DATA, dirs_exist_ok=True)
    PORT = int(os.environ.get("HQ_PORT", 8777))
    while not running(PORT):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
            break
        except OSError:
            PORT += 1   # another program has this port
    else:
        return show(f"http://127.0.0.1:{PORT}/")
    link = f"http://127.0.0.1:{PORT}/"
    print(f"Internship HQ is running at {link}", flush=True)
    threading.Thread(target=idle, daemon=True).start()
    threading.Timer(0.5, show, [link]).start()
    server.serve_forever()

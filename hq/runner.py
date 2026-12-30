"""Runs one job at a time in the bot's own Chrome window and reports progress to the page."""
import json, threading, time, urllib.request
from datetime import date, datetime

from . import engine, store


def sentence(why):
    return "This form " + why if why.split(" ")[0] in ("has", "is", "needs", "wasn't") else why[:1].upper() + why[1:]


def open_questions(role, answers):
    out = []
    for m in role["missing"]:
        a = (answers.get(m["key"]) or {}).get("answer", "")
        if not a or a == m.get("rejected"):
            out.append(m["key"])
    return out


def lane(role, answers):
    """For a shortlisted role, what has to happen next: open, questions, ready or yours."""
    if role["form"] == "ready":
        return "ready"
    if role["form"] == "questions":
        return "questions" if open_questions(role, answers) else "open"
    if role["form"] == "yours" or not engine.reachable(role["url"]):
        return "yours"
    return "open"


class Runner:
    def __init__(self):
        self.guard = threading.Lock()
        self.reset()

    def reset(self):
        self.kind, self.now, self.note, self.log = "", "", "", []
        self.done = self.total = 0
        self.stop, self.waiting, self.reply = False, None, None

    def view(self):
        return dict(kind=self.kind, now=self.now, note=self.note, log=self.log[-60:], done=self.done, total=self.total,
                    stopping=self.stop, waiting=self.waiting)

    def start(self, kind, urls):
        with self.guard:
            if self.kind:
                return "The bot is already working. Wait for it to finish, or press Stop."
            self.reset()
            self.kind = kind
            self.now = "Starting"
        threading.Thread(target=self.work, args=(kind, urls), daemon=True).start()
        return ""

    def say(self, tone, role, text):
        self.log.append(dict(tone=tone, name=f"{role['company']}: {role['title']}" if role else "", text=text))

    def work(self, kind, urls):
        try:
            self.find() if kind == "find" else self.browse(kind, urls)
        except Exception as e:
            text = str(e)
            msg = text.splitlines()[0] if text else type(e).__name__
            if any(w in text for w in ("existing browser session", "ProcessSingleton", "already in use")):
                msg = "The bot's Chrome window is still open from before. Close it, then try again."
            elif "distribution 'chrome' is not found" in text or "Executable doesn't exist" in text:
                msg = "Google Chrome isn't installed in your Applications folder. Install it, then try again."
            elif "closed" in msg.lower():
                msg = "The bot's Chrome window was closed, so it stopped there."
            self.note = msg
            self.say("bad", None, msg)
        finally:
            self.now, self.waiting, self.kind = "", None, ""

    def find(self):
        self.now = "Reading the job lists"
        got = []
        for url in engine.FEEDS:
            try:
                with urllib.request.urlopen(url, timeout=60) as r:
                    got += json.load(r)
            except Exception as e:
                self.say("bad", None, f"Couldn't read one of the job lists ({e})")
        if len(got) < 1:
            self.note = "Couldn't download the job lists. Check your internet and try again."
            return
        n = store.add_listings(got)
        self.note = f"Found {n} new role{'' if n == 1 else 's'}." + (" They're in Discover." if n else "")

    def browse(self, kind, urls):
        from playwright.sync_api import sync_playwright
        answers, todo = store.answers(), []
        for r in sorted(store.roles(), key=lambda r: -r["score"]):
            if engine.board(r["url"]) or r["url"].startswith("added:") or urls and r["url"] not in urls:
                continue
            if kind == "fill" and r["stage"] == "shortlist" and lane(r, answers) == "open":
                todo.append(r)
            if kind == "send" and urls and r["stage"] == "shortlist" and lane(r, answers) == "ready":
                todo.append(r)
            if kind == "together" and urls and r["stage"] in ("shortlist", "unsure"):
                todo.append(r)
        self.total = len(todo)
        if not todo:
            self.note = "Nothing to do right now."
            return
        self.now = "Opening Chrome"
        n = {}
        with sync_playwright() as pw:
            ctx = engine.open_browser(pw)
            try:
                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                for role in todo:
                    if self.stop:
                        break
                    if page.is_closed():
                        page = ctx.new_page()
                    self.now = f"{role['company']}: {role['title']}"
                    result = self.together(page, role) if kind == "together" else self.one(page, role, kind == "send")
                    n[result] = n.get(result, 0) + 1
                    self.done += 1
            finally:
                try:
                    ctx.close()
                except Exception:
                    pass
        self.note = ("Stopped. " if self.stop else "") + self.sum_up(kind, n)

    @staticmethod
    def sum_up(kind, n):
        g = lambda k: n.get(k, 0)
        if kind == "fill":
            bits = [f"{g('ready')} ready to send", f"{g('questions')} need your answers", f"{g('yours')} to finish yourself"]
            return "Filled in. " + ", ".join(bits) + "." + (f" {g('retry')} didn't load, so try again later." if g("retry") else "")
        sent, other = g("applied"), sum(n.values()) - g("applied")
        return f"{sent} sent and confirmed." + (f" {other} not confirmed." if other else "")

    def one(self, page, role, send):
        url = role["url"]
        got = engine.check_one(page, store.profile(), role, store.answers())
        if page.is_closed():
            raise RuntimeError("closed")
        form = "yours" if got["state"] == "hand" else "" if got["state"] == "retry" else got["state"]
        info = dict(form=form, why=got["why"] if got["state"] != "retry" else "The page didn't load last time", link=got["link"], missing=[])
        if form == "questions":
            store.remember(got["missing"])
            info["missing"] = [dict(key=m["key"], rejected=m["rejected"]) for m in got["missing"]]
        if form == "ready":
            info["before"] = engine.shot(page, role, "before")
        store.update(url, **info)
        if form != "ready" or not send:
            k = len(got["missing"])
            self.say({"ready": "good", "": "bad"}.get(form, "wait"), role, {"ready": "Filled in and ready to send", "questions": f"Needs {k} answer{'' if k == 1 else 's'}",
                     "yours": sentence(got["why"]), "": "The page didn't load"}[form])
            return form or "retry"
        today, limit = date.today().isoformat(), store.profile()["search"].get("max_auto_per_day", 10)
        now = store.role(url)
        if sum(r["sent_on"] == today for r in store.roles()) >= limit:
            self.stop = True
            self.say("wait", role, f"Not sent: today's limit of {limit} is used up")
            return "held"
        if self.stop or now["stage"] != "shortlist":
            return "held"
        # Recorded before pressing, so a crash can never lead to applying twice.
        store.update(url, "Pressed Submit", stage="unsure", applied_on=today, sent_on=today)
        try:
            result = engine.press_submit(page, got["frame"])
        except Exception:
            result = "check"
        if result != "applied":
            result = self.wait(page, role, result)
        store.update(url, after=engine.shot(page, role, "after") if not page.is_closed() else "")
        return self.finish(role, result)

    def finish(self, role, result):
        url = role["url"]
        if result == "applied":
            store.move(url, "applied")
            self.say("good", role, "Sent, and confirmed")
        elif result == "later":
            store.move(url, "shortlist")
            store.update(url, form="yours", why="wasn't finished, so it was not sent")
            self.say("wait", role, "Not sent. You can finish it another time")
        else:
            store.update(url, stage="unsure")
            self.say("bad", role, "No confirmation. Look for an email from them")
        return result

    def wait(self, page, role, why, filled=None, left=None):
        """Keep the window open while the user finishes. Notices by itself when the site confirms.
        Returns applied, later, again or check."""
        self.reply = None
        self.waiting = dict(url=role["url"], company=role["company"], title=role["title"], why=why, filled=filled or [], left=left or [], gone=False,
                            resume=store.resume_file(role).name, since=datetime.now().isoformat(timespec="seconds"))
        try:
            page.context.pages[-1].bring_to_front()
        except Exception:
            pass
        ticks = 0
        try:
            while True:
                if self.reply:
                    return self.reply
                if self.stop:
                    return "later" if why != "check" else "check"
                pages = page.context.pages
                if not pages:
                    self.waiting["gone"] = True
                    time.sleep(0.4)
                    continue
                try:
                    pages[-1].wait_for_timeout(400)
                    ticks += 1
                    if ticks % 4 == 0 and engine.outcome(pages[-1]) == "applied" and (why != "together" or ticks > 20):
                        return "applied"
                except Exception:
                    time.sleep(0.4)
        finally:
            self.waiting, self.reply = None, None

    def together(self, page, role):
        """Open a form, fill in what it can, and let the user do the rest."""
        resume = store.resume_file(role)
        try:
            page.goto(engine.form_url(role["link"] or role["url"]), wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(3000)
        except Exception:
            pass
        while True:
            filled, left = [], []
            try:
                filled, left = engine.fill_page(page.context.pages[-1], store.profile(), resume)
            except Exception:
                if not page.context.pages:
                    raise RuntimeError("closed")
            result = self.wait(page, role, "together", filled, left)
            if result != "again":
                if result == "applied":
                    store.move(role["url"], "applied")
                    self.say("good", role, "Applied")
                return result

"""Everything the app remembers, in one SQLite file: roles, their history, and your answers."""
import csv, io, json, re, shutil, sqlite3, threading, uuid, zipfile
from datetime import date, datetime, timedelta
from pathlib import Path

from . import engine

LOCK = threading.RLock()
# new: not looked at yet. shortlist: you want it. unsure: Submit was pressed but nothing confirmed it.
STAGES = ["new", "shortlist", "unsure", "applied", "interview", "offer", "rejected", "skipped", "closed"]
WORDS = dict(new="Moved back to Discover", shortlist="Added to your shortlist", unsure="Not sure it was sent", applied="Applied",
             interview="Interview stage", offer="Offer", rejected="Not moving forward", skipped="Skipped", closed="Posting closed")


def db():
    engine.DATA.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(engine.DATA / "hq.db", timeout=15)
    c.execute("create table if not exists roles(url text primary key, doc text not null)")
    c.execute("create table if not exists events(id integer primary key, url text, at text, what text)")
    c.execute("create table if not exists answers(key text primary key, doc text not null)")
    c.execute("create table if not exists todos(id integer primary key, url text, text text, done text default '', day text default '')")
    c.execute("create table if not exists meta(key text primary key, value text)")
    return c


def run(sql, args=()):
    with LOCK:
        c = db()
        try:
            rows = c.execute(sql, args).fetchall()
            c.commit()
            return rows
        finally:
            c.close()


def roles():
    return [json.loads(d) for (d,) in run("select doc from roles")]


def role(url):
    r = run("select doc from roles where url=?", (url,))
    return json.loads(r[0][0]) if r else None


def put(doc):
    run("insert or replace into roles values(?,?)", (doc["url"], json.dumps(doc, ensure_ascii=False)))


def note(url, what):
    run("insert into events(url, at, what) values(?,?,?)", (url, datetime.now().isoformat(timespec="minutes"), what))


def update(url, event="", **kw):
    with LOCK:
        d = role(url)
        if d:
            put({**d, **kw})
            if event:
                note(url, event)


def events():
    out = {}
    for url, at, what in run("select url, at, what from events order by id desc"):
        out.setdefault(url, []).append(dict(at=at, what=what))
    return out


def blank(**kw):
    return {**dict(url="", company="", title="", location="", posted="", score=0, notes="", resume="ai", stage="new", form="", why="", missing=[],
                   link="", before="", after="", sent_on="", applied_on="", due="", due_what="", memo="", added=date.today().isoformat()), **kw}


def move(url, stage):
    """Change a role's stage, keeping dates and reminders sensible."""
    with LOCK:
        d = role(url)
        if not d or stage not in STAGES or d["stage"] == stage:
            return
        kw = dict(stage=stage)
        if stage in ("applied", "interview", "offer") and not d["applied_on"]:
            kw["applied_on"] = date.today().isoformat()
        if stage == "applied" and d["due_what"] in ("", "Closes"):
            kw.update(due=(date.today() + timedelta(days=14)).isoformat(), due_what="Follow up")
        if stage in ("shortlist", "new"):
            kw.update(applied_on="", sent_on="", form="", why="", missing=[])
            if d["due_what"] == "Follow up":
                kw.update(due="", due_what="")
        if stage in ("rejected", "skipped", "closed", "offer") and d["due_what"] in ("Follow up", "Closes"):
            kw.update(due="", due_what="")
        update(url, WORDS[stage], **kw)


def answers():
    return {k: json.loads(d) for k, d in run("select key, doc from answers")}


def put_answer(key, doc):
    run("insert or replace into answers values(?,?)", (key, json.dumps(doc, ensure_ascii=False)))


def remember(missing):
    """Add new questions, keeping answers already there."""
    with LOCK:
        have = answers()
        for m in missing:
            a = have.get(m["key"]) or dict(answer="", question=m["question"], options=[], company=m["company"], url=m["url"])
            a["kind"] = m["kind"]
            a["options"] = m["options"] or a["options"]
            put_answer(m["key"], a)


def profile():
    p = json.loads((engine.DATA / "profile.json").read_text(encoding="utf-8"))
    p.setdefault("weekly_goal", 10)
    return p


def save_profile(p):
    f = engine.DATA / "profile.json"
    t = f.with_suffix(".tmp")
    t.write_text(json.dumps(p, indent=2, ensure_ascii=False), encoding="utf-8")
    t.replace(f)


RESUME_NAMES = dict(ai="AI and data science", analytics="Analytics", salesforce="Salesforce")


def resumes():
    p = profile()
    return [dict(key=k, name=p.get("resume_names", {}).get(k) or RESUME_NAMES.get(k, k), file=Path(f).name) for k, f in sorted(p["resumes"].items())]


def resume_file(role):
    """The role's resume, or the first one you have if that one is gone."""
    have = profile()["resumes"]
    return engine.DATA / (have.get(role["resume"]) or next(iter(have.values())))


def choose_resume(company, title):
    """Software roles get the software resume, if there is one. The rest is decided by the title."""
    if "software" in profile()["resumes"] and re.search(r"software|developer|full.?stack|front.?end|back.?end|\bweb\b", title, re.I) and not re.search(r"\bai\b|machine|\bml\b|data", title, re.I):
        return "software"
    return engine.pick_resume(company, title)


def add_resume(name, filename, data):
    """Keep a PDF under its own file name, because that's the name companies see. The same label replaces the old one."""
    if data[:4] != b"%PDF" or len(data) > 10_000_000:
        raise ValueError("the resume has to be a PDF under 10 MB")
    name = name.strip()[:60]
    key = next((r["key"] for r in resumes() if r["name"].lower() == name.lower()), "") or re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    if not key:
        raise ValueError("give the resume a name")
    file = re.sub(r"[^\w. ()-]", "_", Path(filename.replace("\\", "/")).stem)[:100] + ".pdf"
    with LOCK:
        folder = engine.DATA / "resumes" / key
        folder.mkdir(parents=True, exist_ok=True)
        (folder / file).write_bytes(data)
        p = profile()
        p["resumes"][key] = f"resumes/{key}/{file}"
        p.setdefault("resume_names", {})[key] = name
        save_profile(p)
        for r in roles():   # forms filled with the old file have to be filled in again
            if r["resume"] == key and r["stage"] == "shortlist" and r["form"] == "ready":
                update(r["url"], form="", why="Your resume changed, so fill it in again")
    return key


def add_listings(listings):
    """Add roles that fit, and close ones that were taken down. Returns how many are new."""
    p = profile()
    with LOCK:
        have = roles()
        seen = {r["url"] for r in have} | {engine.key(r["company"], r["title"]) for r in have}
        live, fresh = set(), 0
        for x in listings:
            fit = engine.judge(x, p)
            if not x.get("active"):
                continue
            k = engine.key(x["company_name"], x["title"])
            live |= {k, x["url"]}
            if not fit or k in seen or x["url"] in seen:
                continue
            seen |= {k, x["url"]}
            put(blank(url=x["url"], company=x["company_name"], title=x["title"], location=fit[1], notes=fit[2], score=fit[0],
                      posted=datetime.fromtimestamp(x["date_posted"]).date().isoformat(), resume=choose_resume(x["company_name"], x["title"])))
            fresh += 1
        for r in have:
            if r["stage"] in ("new", "shortlist") and not r.get("mine") and r["url"] not in live and engine.key(r["company"], r["title"]) not in live:
                move(r["url"], "closed")
    return fresh


def closing(notes, posted):
    m = re.search(r"closes ([a-z]{3})[a-z]* (\d{1,2})", notes, re.I)
    if not m:
        return ""
    start = date.fromisoformat(posted) if posted else date.today()
    d = datetime.strptime(f"{m[1].title()} {m[2]} {start.year}", "%b %d %Y").date()
    return (d if d >= start else d.replace(year=d.year + 1)).isoformat()


def bring_in(old):
    """Copy roles, answers, details, resumes and pictures from the earlier bot's folder."""
    old = Path(old)
    load = lambda n: json.loads((old / n).read_text(encoding="utf-8")) if (old / n).exists() else {}
    if (old / "profile.json").exists():
        shutil.copy(old / "profile.json", engine.DATA / "profile.json")
    for a, b in (("resumes", "resumes"), ("screenshots", "pictures")):
        if (old / a).is_dir():
            shutil.copytree(old / a, engine.DATA / b, dirs_exist_ok=True)
    for k, v in load("answers.json").items():
        if not engine.unreadable(v["question"]):
            put_answer(k, v)
    state, n = load("state.json"), 0
    if (old / "jobs.csv").exists():
        with (old / "jobs.csv").open(newline="", encoding="utf-8-sig") as f:
            for r in csv.DictReader(f):
                i = state.get(r["url"], {})
                end = closing(r["notes"], r["posted"])
                stage = {"check": "unsure"}.get(r["status"], r["status"])
                if stage == "new" and end and end < date.today().isoformat():
                    stage = "closed"
                name = re.sub(r"[^A-Za-z0-9]+", "_", f"{r['applied_on']}_{r['company']}_{r['title']}")[:90] if r["applied_on"] else ""
                pic = lambda w: i.get(w) or (f"{name}_{w}.png" if name and (engine.SHOTS / f"{name}_{w}.png").exists() else "")
                notes = re.sub(r"closes [a-z]+ \d+\.?\s*|^checked: fits\.?\s*", "", r["notes"], flags=re.I)
                put(blank(url=r["url"], company=r["company"], title=r["title"], location=r["location"], posted=r["posted"], score=int(r["score"] or 0),
                          notes=notes, resume=r["resume"], stage=stage, link=i.get("link", ""), before=pic("before"), after=pic("after"),
                          applied_on=r["applied_on"], due=end if stage == "new" else "", due_what="Closes" if end and stage == "new" else ""))
                note(r["url"], "Brought over from the earlier bot")
                n += 1
    return n


def todos():
    return [dict(id=i, url=u, text=t, done=d, day=y) for i, u, t, d, y in run("select id, url, text, done, day from todos order by id")]


def add_todo(text, url="", day=""):
    run("insert into todos(url, text, day) values(?,?,?)", (url, text[:300], day))


PREP = ["Read the posting again and list the three things they care about most", "Practise a two-minute story about something you built",
        "Read up on what the company does and any recent news", "Prepare three questions to ask them", "Test your camera, sound and link the day before"]


def add_prep(url):
    have = {t["text"] for t in todos() if t["url"] == url}
    for p in PREP:
        if p not in have:
            add_todo(p, url)
    note(url, "Added an interview prep list")


def meta():
    return dict(run("select key, value from meta"))


def set_meta(key, value):
    run("insert or replace into meta values(?,?)", (key, value))


def bring(items):
    """Add roles you pasted or exported yourself. Known ones only move forward, never back. Returns (added, updated)."""
    added = updated = 0
    with LOCK:
        have = {}
        for r in roles():
            for k in (r["url"], r.get("origin"), engine.key(r["company"], r["title"])):
                if k:
                    have.setdefault(k, r["url"])
        for x in items:
            f = lambda k: str(x.get(k) or "").strip()[:500]
            company, title, url, src = f("company"), f("title"), f("url"), f("source")
            stage = x.get("stage") if x.get("stage") in ("shortlist", "applied", "interview", "offer", "rejected") else "shortlist"
            if not company or not title:
                continue
            url = url if re.match(r"https?://[^\s/]+\.", url) else ""
            old = have.get(url) or have.get(engine.key(company, title))
            if not old:
                old = url or "added:" + uuid.uuid4().hex
                put(blank(url=old, company=company, title=title, location=f("location"), stage="shortlist", score=8, mine=True, source=src,
                          resume=choose_resume(company, title)))
                note(old, f"Added from {src}" if src else "Added by you")
                have[old] = have[engine.key(company, title)] = old
                added += 1
            elif stage != "shortlist" and role(old)["stage"] in ("new", "shortlist", "unsure", "skipped", "closed"):
                updated += 1
            else:
                continue
            if stage != "shortlist":
                move(old, stage)
                if f("date"):
                    on = date.fromisoformat(f("date"))
                    after, r = on + timedelta(days=14), role(old)
                    kw = dict(applied_on=on.isoformat())
                    if r["due_what"] == "Follow up":   # don't create a pile of overdue reminders for old applications
                        kw.update(dict(due=after.isoformat()) if after >= date.today() else dict(due="", due_what=""))
                    update(old, **kw)
            elif f("due") and not role(old)["due"]:
                update(old, due=date.fromisoformat(f("due")).isoformat(), due_what="Closes")
    return added, updated


def rekey(old, new):
    """Point a role at the company's own form, keeping its history, tasks and where it came from."""
    with LOCK:
        d = role(old)
        put({**d, "url": new, "origin": d.get("origin") or old, "source": d.get("source") or engine.board(old), "form": "", "why": "", "missing": [], "link": ""})
        run("delete from roles where url=?", (old,))
        for t in ("events", "todos"):
            run(f"update {t} set url=? where url=?", (new, old))
        note(new, "Linked to the company's own form")


def read_date(s):
    for f in ("%m/%d/%y", "%m/%d/%Y", "%Y-%m-%d", "%b %d, %Y", "%B %d, %Y"):
        for part in (s.split(",")[0].split(" ")[0], s.strip()):
            try:
                return datetime.strptime(part, f).date().isoformat()
            except ValueError:
                pass
    return ""


def read_export(name, data):
    """Read LinkedIn's own data export: the whole .zip, or one of the job .csv files from it."""
    files = {name: data}
    if data[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            files = {i.filename: z.read(i) for i in z.infolist() if re.search(r"(job applications?|saved jobs?)[^/]*\.csv$", i.filename, re.I) and i.file_size < 30_000_000}
    out = {}
    for n, raw in files.items():
        lines = raw.decode("utf-8-sig", "replace").splitlines(keepends=True)
        start = next((i for i, l in enumerate(lines) if "company" in l.lower() and "title" in l.lower()), None)   # some exports start with a note
        if start is None:
            continue
        for row in csv.DictReader(io.StringIO("".join(lines[start:]))):
            g = lambda *w: next((v.strip() for k, v in row.items() if k and isinstance(v, str) and all(x in k.lower() for x in w)), "")
            applied = bool(g("application", "date")) or "application" in n.lower()
            url = re.sub(r"[?#].*", "", g("url")).replace("http://", "https://")
            x = dict(company=g("company"), title=g("title"), url=url, stage="applied" if applied else "shortlist", date=read_date(g("date")), source="LinkedIn")
            k = url or (x["company"], x["title"])
            if x["company"] and x["title"] and (k not in out or applied):
                out[k] = x
    return sorted(out.values(), key=lambda x: x["date"], reverse=True)

"""Finds listings, reads application forms and fills them in. It never decides to send anything itself."""
import json, os, re, urllib.request
from datetime import date, datetime
from pathlib import Path

DATA = Path(os.environ.get("HQ_DATA") or Path(__file__).resolve().parent.parent / "data")
SHOTS = DATA / "pictures"
FEEDS = [
    "https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json",
    "https://raw.githubusercontent.com/vanshb03/Summer2027-Internships/dev/.github/scripts/listings.json",
]

# ---------- finding roles ----------

NY = re.compile(r"\bnyc\b|new york|brooklyn|queens|manhattan|jersey city|newark|hoboken|harrison|secaucus", re.I)
UPSTATE = re.compile(r"buffalo|rochester|syracuse|albany|amherst|malta|corning|schenectady|fairport|owego", re.I)
OTHER_STATE = re.compile(r",\s*(?!NY\b|NJ\b)[A-Z]{2}\b")   # Newark, CA is not Newark, NJ
REMOTE = re.compile(r"remote", re.I)


def near_ny(loc):
    return bool(NY.search(loc)) and not UPSTATE.search(loc) and not OTHER_STATE.search(loc)

WANT = {
    r"\bdata scien": 6, r"\bdata analy|\banalytics\b|business intelligence": 6, r"\bai\b|artificial intelligence|agentic|llm": 5,
    r"machine learning|\bml\b": 4, r"\bdata engineer|\bdata\b": 4, r"software engineer|software develop|full.?stack": 2,
    r"product analy|business analy|insights": 3,
}
GRAD_ONLY = re.compile(r"ph\.?\s?d|master'?s|\bmba\b|\bgraduate\b|\bms\b", re.I)
WRONG = re.compile(r"hardware|mechanical|electrical|civil|fpga|manufactur|wireless|photonic|co-?op|\b(spring|fall|winter)\b|high school|cuny|sales|legal", re.I)


def key(company, title):
    return re.sub(r"[^a-z0-9]", "", company.lower()), " ".join(sorted(set(re.findall(r"[a-z]+", title.lower().replace("engineering", "engineer"))) - {"intern", "internship", "summer", "and", "program"}))


def pick_resume(company, title):
    if "salesforce" in company.lower():
        return "salesforce"
    if re.search(r"analy|insight|reporting|business|intelligence unit", title, re.I) and not re.search(r"\bai\b|machine|agentic", title, re.I):
        return "analytics"
    return "ai"


def judge(x, profile, today=None):
    """Return (score, location, notes) for a listing, or None if it doesn't fit."""
    cfg = profile["search"]
    title, company = x.get("title", ""), x.get("company_name", "")
    if not x.get("active") or x.get("is_visible") is False:
        return None
    if "terms" in x and "Summer 2027" not in (x["terms"] or []):
        return None
    if "terms" not in x and x.get("season") and "summer" not in str(x["season"]).lower():
        return None
    if WRONG.search(title) or (GRAD_ONLY.search(title) and not re.search(r"undergrad|bachelor|\bbs\b", title, re.I)):
        return None
    if any(company.lower().startswith(s.lower()) for s in cfg["skip_companies"]):
        return None
    degrees = x.get("degrees") or []
    if degrees and "Bachelor's" not in degrees:
        return None
    sponsorship = x.get("sponsorship") or ""
    if "citizen" in sponsorship.lower():
        return None
    locs = [l for l in (x.get("locations") or []) if near_ny(l) or (REMOTE.search(l) and not re.search(r"canada|uk|india|europe", l, re.I))]
    if not locs:
        return None
    score = max([v for k, v in WANT.items() if re.search(k, title, re.I)], default=0)
    if not score:
        return None
    age = ((today or date.today()) - datetime.fromtimestamp(x.get("date_posted", 0)).date()).days
    if age > cfg["max_age_days"]:
        return None
    score += 3 if age <= 7 else 2 if age <= 14 else 1 if age <= 30 else 0
    notes = []
    if any(near_ny(l) for l in locs):
        score += 1
    else:
        notes.append("remote: check it works for CPT")
    if "not offer" in sponsorship.lower():
        score -= 3
        notes.append("no sponsorship offered")
    return score, "; ".join(locs), "; ".join(notes)


# ---------- filling in forms ----------

# Finds every visible field in a page and works out its question from the label.
SCAN = r"""() => {
  const text = e => (e ? (e.innerText || e.textContent || '') : '').replace(/\s+/g, ' ').trim();
  const out = []; let n = 0;
  const yn = b => /^(yes|no)$/i.test(text(b));
  const isPick = l => l.control && /radio|checkbox/.test(l.control.type) ;
  // The question above a set of choices: the nearest label or heading that isn't itself one of the choices.
  const heading = (e, up) => {
    for (let c = e, i = 0; c && c !== document.body && i < up; c = c.parentElement, i++) {
      for (const l of c.querySelectorAll('legend, label, [class*=question-title], [class*=heading], .application-label')) {
        const t = text(l);
        if (t && !/^(yes|no)$/i.test(t) && !isPick(l) && !l.querySelector('input, button, select, textarea')) return {t, el: l};
      }
    }
    return null;
  };
  const star2 = l => l && (/[*\u2731]\s*$/.test(text(l.el)) || /required/i.test(String(l.el.className || '')));
  // Yes/No questions made of two buttons (Ashby).
  const boxes = new Set();
  for (const b of document.querySelectorAll('button')) {
    if (!yn(b)) continue;
    const p = b.parentElement, two = p ? [...p.querySelectorAll('button')].filter(yn) : [];
    if (two.length !== 2 || boxes.has(p)) continue;
    boxes.add(p);
    const h = heading(p, 4), id = 'b' + (n++);
    p.setAttribute('data-bot', id);
    const on = x => /active|selected|checked/i.test(String(x.className)) || x.getAttribute('aria-pressed') === 'true' || x.getAttribute('aria-checked') === 'true';
    out.push({id, type: 'yesno', label: h ? h.t.slice(0, 600) : '', group: '', name: id, gid: id, value: '', accept: '', required: !!star2(h), has: two.some(on), opts: ['Yes', 'No']});
  }
  for (const e of document.querySelectorAll('input, textarea, select')) {
    const type = (e.type || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image', 'password', 'search'].includes(type) || e.disabled) continue;
    if ([...boxes].some(b => b.contains(e))) continue;
    const box = e.getBoundingClientRect();
    if (type !== 'file' && (box.width < 2 || box.height < 2 || e.getAttribute('aria-hidden') === 'true')) continue;
    let label = text(e.labels && e.labels[0]);
    const by = e.getAttribute('aria-labelledby');
    if (!label && by) label = by.split(' ').map(i => text(document.getElementById(i))).join(' ').trim();
    if (!label) label = e.getAttribute('aria-label') || '';
    let group = text(e.closest('fieldset') && e.closest('fieldset').querySelector('legend'));
    if (!group) { const g = e.closest('[role=group]'); if (g && g.getAttribute('aria-labelledby')) group = text(document.getElementById(g.getAttribute('aria-labelledby'))); }
    if (!label) { const q = e.closest('.application-question'); label = text(q && q.querySelector('.application-label .text, .application-label')); }
    if (!label) { const p = e.closest('li, [class*=field]'); label = text(p && p.querySelector('label, .application-label, [class*=label]')); }
    if (!group && (type === 'radio' || type === 'checkbox')) { const q = e.closest('.application-question'); if (q) { group = text(q.querySelector('.application-label .text, .application-label')); label = text(e.closest('label')) || label; } }
    let head = null, gid = e.name || '';
    if (type === 'radio' || (type === 'checkbox' && e.closest('fieldset') && e.closest('fieldset').querySelectorAll('input[type=checkbox]').length > 1)) {
      const fs = e.closest('fieldset, [role=radiogroup], [role=group]');
      if (!group) { head = heading(fs || e.parentElement, 5); group = head ? head.t : ''; }
      if (fs && type === 'checkbox') { gid = fs.getAttribute('data-gid') || 'g' + n; fs.setAttribute('data-gid', gid); }
    }
    if (!label) label = e.placeholder || e.name || e.id || '';
    const id = 'b' + (n++); e.setAttribute('data-bot', id);
    let has = !!(e.value || '').trim(), opts = [];
    if (type === 'radio' || type === 'checkbox') {
      const fs = document.querySelector('[data-gid="' + gid + '"]');
      const same = fs ? [...fs.querySelectorAll('input[type=checkbox]')] : e.name ? [...document.querySelectorAll('input')].filter(x => x.name === e.name && x.type === e.type) : [e];
      has = same.some(x => x.checked);
    }
    if (type === 'file') has = !!(e.files && e.files.length);
    if (e.getAttribute('role') === 'combobox') {
      let c = e; for (let i = 0; i < 6 && c.parentElement && !has; i++) { c = c.parentElement; if (c.querySelectorAll('[role=combobox]').length > 1) break; if (c.querySelector('[class*=singleValue],[class*=single-value],[class*=multiValue],[class*=multi-value]')) has = true; }
    }
    if (e.tagName === 'SELECT') { opts = [...e.options].map(text).filter(Boolean); has = !!e.value && e.selectedIndex > 0; }
    const lab = e.labels && e.labels[0];
    const star = /[*\u2731]\s*$/.test(label) || /[*\u2731]\s*$/.test(group) || /required/i.test((lab && lab.className && String(lab.className)) || '') || !!star2(head);
    out.push({id, type: e.tagName === 'SELECT' ? 'select' : e.getAttribute('role') === 'combobox' ? 'combobox' : e.tagName === 'TEXTAREA' ? 'textarea' : type,
      label: label.slice(0, 600), group: group.slice(0, 600), name: e.name || e.id || '', gid: gid || e.id || id, value: e.value || '',
      accept: e.accept || '', required: e.required || e.getAttribute('aria-required') === 'true' || star, has, opts});
  }
  return out;
}"""

# Questions the bot must leave for you, because a wrong answer matters or only you can answer.
LEAVE = re.compile(r"authori[sz]|eligible to work|legally|gender|pronoun|race|ethnic|hispanic|latin|veteran|disab|sexual|transgender|"
                   r"salary|compensation expect|criminal|convict|non-?compete|garden leave|\breferr|18 years|\bage\b|birth|social security|passport|"
                   r"visa (type|status)|agree|consent|certify|acknowledg|signature|privacy", re.I)
SPONSOR = re.compile(r"(require|need)\b.*sponsor", re.I)


def answer(field, p):
    """What to put in a field, or None to leave it for the user."""
    q = f"{field['label']} {field['group']}".strip()
    name = field["name"].lower()
    short = field["label"].strip(" *:\u2731").lower()
    if field["type"] in ("checkbox", "radio", "yesno"):
        return None
    if "sponsor" in q.lower():
        # Only "do you need sponsorship?" dropdowns, with the answer you set in profile.json.
        # "Can you work WITHOUT sponsorship?" flips the meaning, so that one is always left for you.
        plain = SPONSOR.search(q) and "without" not in q.lower() and field["type"] in ("select", "combobox")
        return (p["needs_sponsorship"] or None) if plain else None
    if LEAVE.search(q):
        return None
    if len(short) > 90:
        return None
    rules = [
        (r"preferred.*(first|name)", p["first_name"]),
        (r"^(legal )?first name|^given name|firstname|first_name", p["first_name"]),
        (r"^(legal )?last name|^surname|^family name|lastname|last_name", p["last_name"]),
        (r"^(full |your |legal |full legal |legal full )?name$|full legal name", p["full_name"]),
        (r"e-?mail", p["email"]),
        (r"^(phone|mobile)( number)?$|^telephone", p["phone"]),
        (r"linkedin", p["linkedin"]), (r"github", p["github"]),
        (r"website|portfolio", p["website"]),
        (r"^(school|university|college)|name of (school|university)", p["school"]),
        (r"^degree", p["degree"]),
        (r"^(major|discipline|field of study)", p["major"]),
        (r"^(expected )?graduation (date|month and year)", f"{p['grad_month']} {p['grad_year']}"),
        (r"^end date year|^(expected )?graduation year", p["grad_year"]),
        (r"^end date month|^(expected )?graduation month", p["grad_month"]),
        (r"^(current )?(location|city)|^location \(city\)", p["city"]),
        (r"^country$", "United States"),
    ]
    for pattern, value in rules:
        if re.search(pattern, short) or (short == name and re.search(pattern, name)):
            return value or None
    return None


def choose(options, want):
    """Index of the option that matches, exact first, then a start-of-text match."""
    norm = [re.sub(r"\s+", " ", o).strip().lower() for o in options]
    w = want.strip().lower()
    if w in norm:
        return norm.index(w)
    hits = [i for i, o in enumerate(norm) if o.startswith(w) and (w not in ("yes", "no") or re.match(rf"{w}\b", o))]
    return hits[0] if len(hits) == 1 else None


def fill_field(page, frame, f, value):
    el = frame.locator(f"[data-bot='{f['id']}']")
    if f["type"] == "select":
        opts = el.locator("option").all_inner_texts()
        i = choose(opts, value)
        if i is None:
            return False
        el.select_option(index=i)
        return True
    if f["type"] == "combobox":
        el.click()
        el.fill(value.split(",")[0])
        box = frame.locator("[role=option]:visible")
        for _ in range(12):
            page.wait_for_timeout(250)
            if box.count() and choose(box.all_inner_texts(), value.split(",")[0]) is not None:
                break
        opts = box.all_inner_texts()
        i = choose(opts, value)
        if i is None:
            i = choose(opts, value.split(",")[0])
        if i is None:
            el.fill("")
            page.keyboard.press("Escape")
            return False
        box.nth(i).click()
        return True
    if el.input_value().strip():   # the site already filled this from your resume
        return "kept"
    el.fill(value)
    return True


UPLOADED = set()   # frames where the resume went in; some sites then hide the upload box


def fill_page(page, profile, resume):
    """Fill every frame of the page. Returns (filled, left_for_user)."""
    filled, left = [], []
    for frame in page.frames:
        try:
            fields = frame.evaluate(SCAN)
        except Exception:
            continue
        sent = False
        # Resume first: some sites read it and fill in other boxes themselves.
        for f in fields:
            about = f"{f['label']} {f['group']} {f['name']}"
            if f["type"] == "file" and not sent and re.search(r"resume|\bcv\b", about, re.I) and not re.search(r"cover|transcript", f["label"] + f["name"], re.I):
                frame.locator(f"[data-bot='{f['id']}']").set_input_files(str(resume))
                filled.append("Resume: " + resume.name)
                sent = True
                UPLOADED.add(frame)
        if sent:
            page.wait_for_timeout(2500)
            fields = frame.evaluate(SCAN)
        for f in fields:
            if f["type"] == "file":
                continue
            value, ok = answer(f, profile), False
            if value:
                try:
                    ok = fill_field(page, frame, f, value)
                except Exception:
                    ok = False
            label = (f["group"] or f["label"]) if f["type"] in ("checkbox", "radio") else f["label"]
            label = label.strip(" *")[:110]
            if ok:
                filled.append(f"{label}: " + ("already filled, check it" if ok == "kept" else value))
            elif label and label not in left:
                left.append(label)
                try:
                    frame.locator(f"[data-bot='{f['id']}']").evaluate("e => { e.style.outline = '3px solid #ff7a1a'; e.style.outlineOffset = '2px'; }")
                except Exception:
                    pass
    return filled, left


# ---------- automatic mode ----------

AUTO_SITES = {"greenhouse.io": "greenhouse", "jobs.lever.co": "lever", "jobs.ashbyhq.com": "ashby"}
DEMOGRAPHIC = re.compile(r"gender|pronoun|\brace\b|ethnic|hispanic|latin|veteran|disabilit|sexual|transgender|lgbt", re.I)
PER_COMPANY = re.compile(r"\b(?-i:us)\b|\b(our|here|this company|relative|family member)\b|\bwhy\b|interest(s|ed)? (you|in)|previously|conflict", re.I)
DONE = re.compile(r"thank(s| you) for (applying|your application|your interest)|application (has been |was |is )?(successfully )?(submitted|received|sent)|"
                  r"(received|submitted) your application|successfully (submitted|applied)", re.I)


def site_of(url):
    host = url.split("//")[-1].split("/")[0].lower()
    return next((v for k, v in AUTO_SITES.items() if host == k or host.endswith("." + k)), None)


def board(url):
    """LinkedIn or Handshake. Both ban automated tools, so the bot never opens them."""
    host = url.split("//")[-1].split("/")[0].lower()
    return next((v for k, v in {"linkedin.com": "LinkedIn", "joinhandshake.com": "Handshake"}.items() if host == k or host.endswith("." + k)), "")


def unreadable(q):
    """True when the bot only found an option or a bare field name, not the question."""
    return bool(re.fullmatch(r"\W*(yes|no|true|false|on|n/?a|other|((may|june|dec|december|spring|fall)[/ \w]* )?20\d\d|select\.*|type your (response|answer)|.{0,2})\W*", q, re.I)
                or re.search(r"cards\[|^[a-z]+\[[\w-]+\]", q, re.I))


AGREEMENT = re.compile(r"signature disclosure|electronic (record|signature)|terms and conditions|e-?sign|arbitration|by (typing|signing|entering) (your|my) (full |legal )?name", re.I)


def agreement(q):
    """Legal text the user has to read and accept on the company's own page."""
    return bool(AGREEMENT.search(q)) or len(q) >= 580


def question_of(f):
    q = (f["group"] or f["label"]) if f["type"] in ("radio", "checkbox") else f["label"]
    return re.sub(r"\s+", " ", q).strip(" *\u2731")


def answer_key(f, company):
    """Questions about a company, essays and consent boxes are saved per company. The rest are reused everywhere."""
    q = question_of(f)
    if f["type"] in ("textarea", "checkbox") or PER_COMPANY.search(q) or company.lower().split()[0] in q.lower():
        return f"{company} | {q}"
    return q


def options_for(page, frame, f, fields, typed=""):
    if f["type"] == "select":
        return f["opts"]
    if f["type"] in ("radio", "checkbox"):
        return [x["label"].strip() for x in fields if x["gid"] == f["gid"] and x["type"] == f["type"]] if f["group"] else ["Yes", "No"]
    if f["type"] == "yesno":
        return ["Yes", "No"]
    if f["type"] == "combobox":
        try:
            el = frame.locator(f"[data-bot='{f['id']}']")
            el.click()
            page.wait_for_timeout(400)
            if typed:   # boxes that only suggest things once you type, like Location
                el.fill(typed.split(",")[0])
                page.wait_for_timeout(2500)
            opts = frame.locator("[role=option]:visible").all_inner_texts()
            if typed:
                el.fill("")
            page.keyboard.press("Escape")
            return [o.strip() for o in opts] if len(opts) <= 20 else []
        except Exception:
            pass
    return []


def put(page, frame, f, fields, value):
    """Put one of your saved answers into the form. Returns True only if it went in."""
    if f["type"] == "yesno":
        if value.strip().lower() not in ("yes", "no"):
            return False
        frame.locator(f"[data-bot='{f['id']}'] button").filter(has_text=re.compile(rf"^\s*{value.strip()}\s*$", re.I)).click()
        return True
    if f["type"] in ("radio", "checkbox"):
        if not f["group"]:   # a single consent box
            if value.lower() != "yes":
                return False
            picks = [f]
        else:
            same = [x for x in fields if x["gid"] == f["gid"] and x["type"] == f["type"]]
            found = [choose([x["label"] for x in same], v) for v in (value.split(" | ") if f["type"] == "checkbox" else [value])]
            if None in found:
                return False
            picks = [same[i] for i in found]
        for target in picks:
            frame.locator(f"[data-bot='{target['id']}']").check(force=True)
        return True
    return bool(fill_field(page, frame, f, value))


def auto_fill(page, profile, job, saved):
    """Fill the form from profile.json and your saved answers.
    Returns (form frame or None, questions still unanswered, reason to stop or '')."""
    have = profile["resumes"]
    resume = DATA / (have.get(job["resume"]) or next(iter(have.values())))
    fill_page(page, profile, resume)
    for frame in page.frames:
        try:
            fields = frame.evaluate(SCAN)
        except Exception:
            continue
        if frame not in UPLOADED and not any(f["type"] == "file" and f["has"] for f in fields):
            continue   # not the application form
        strict, missing, done = site_of(page.url) == "ashby", [], set()
        for f in fields:
            group = (f["type"], f["gid"])
            if f["type"] == "file" and frame in UPLOADED and re.search(r"resume|\bcv\b", f"{f['label']} {f['group']} {f['name']}", re.I):
                continue
            if f["has"] or (f["type"] in ("radio", "checkbox") and group in done):
                continue
            done.add(group)
            q, k = question_of(f), answer_key(f, job["company"])
            value = (saved.get(k) or {}).get("answer", "")
            if value:
                try:
                    if put(page, frame, f, fields, value):
                        continue
                except Exception:
                    pass
            optional = DEMOGRAPHIC.search(q) or "optional" in q.lower()
            if not (f["required"] or (strict and not optional and f["type"] != "file")):
                continue
            if f["type"] == "file":
                return frame, missing, f"needs a file: {q or f['name']}"
            if unreadable(q):
                return frame, missing, "has a question the bot can't read"
            if agreement(q):
                return frame, missing, "has an agreement you need to read and accept yourself"
            opts = options_for(page, frame, f, fields) or (options_for(page, frame, f, fields, value) if value and f["type"] == "combobox" else [])
            # "rejected" is a saved answer that this form wouldn't take.
            missing.append(dict(key=k, question=q, options=opts, company=job["company"], url=page.url, kind=f["type"], rejected=value))
        captcha = frame.locator("iframe[src*='hcaptcha'][src*='checkbox']:visible, iframe[src*='recaptcha/api2/anchor']:not([src*='size=invisible']):visible, iframe[src*='challenges.cloudflare']:visible")
        return frame, missing, "has a CAPTCHA" if captcha.count() else ""
    return None, [], "no application form found (it may have closed)"


def shot(page, job, when):
    SHOTS.mkdir(exist_ok=True)
    name = re.sub(r"[^A-Za-z0-9]+", "_", f"{date.today()}_{job['company']}_{job['title']}")[:90]
    try:
        page.screenshot(path=str(SHOTS / f"{name}_{when}.png"), full_page=True)
        return f"{name}_{when}.png"
    except Exception:
        return ""


CODE = re.compile(r"verification code was sent|enter the (\d+|\w+)[- ]character code|security code", re.I)
REFUSED = re.compile(r"needs corrections|missing entry for required|this field is required|please (complete|fill (in|out)) (all|the|this)|"
                     r"couldn.t submit your application|flagged as (possible )?spam", re.I)


SUBMIT = re.compile(r"^\s*submit( your)?( application)?\s*$", re.I)


def press_submit(page, frame):
    """Press Submit once. Returns "applied" (the site confirmed it), "code" (it emailed the user a security code),
    "refused" (it wants something fixed), "nobutton", or "check" (no clear answer)."""
    button = frame.get_by_role("button", name=SUBMIT)
    if button.count() != 1:
        return "nobutton"
    button.click()
    for i in range(20):
        page.wait_for_timeout(1000)
        said = outcome(page)
        if said == "applied" or (said and i >= 2):
            return said
    return "check"


def outcome(page):
    """What the page says about the application right now: "applied", "code", "refused" or ""."""
    said, waiting = "", False
    for fr in page.frames:
        try:
            waiting = waiting or any(b.is_visible() for b in fr.get_by_role("button", name=SUBMIT).all())
        except Exception:
            pass
    for fr in page.frames:
        try:
            body = fr.locator("body").inner_text(timeout=2000)
        except Exception:
            continue
        if DONE.search(body) and not waiting:   # job ads also say "thank you for your interest"
            return "applied"
        said = said or ("code" if CODE.search(body) else "refused" if REFUSED.search(body) else "")
    return said


def open_browser(pw):
    """The bot's own Chrome window. Sign-ins you do in it are remembered."""
    return pw.chromium.launch_persistent_context(str(DATA / "browser_data"), channel=os.environ.get("BOT_CHANNEL", "chrome") or None,
                                                 headless=bool(os.environ.get("BOT_HEADLESS")), no_viewport=True)


def reachable(url):
    """Can the bot apply here by itself? go.vansh.nyc links redirect, so those have to be opened to find out."""
    return bool(site_of(url)) or "go.vansh.nyc" in url


def check_one(page, profile, job, saved):
    """Open one application and fill it in, without sending it.
    Returns dict(state="ready" | "questions" | "hand" | "retry", why, missing, frame, link)."""
    out = dict(state="hand", why="", missing=[], frame=None, link=job["url"])
    try:
        for attempt in (1, 2):   # one retry for a dropped connection
            try:
                page.goto(form_url(job["url"]), wait_until="domcontentloaded", timeout=45000)
                break
            except Exception:
                if attempt == 2:
                    raise
                page.wait_for_timeout(3000)
        page.wait_for_timeout(2500)
        out["link"] = page.url
        if not site_of(page.url):
            out["why"] = "is on a site the bot can't apply on"
            return out
        if form_url(page.url).split("?")[0] != page.url.split("?")[0]:
            page.goto(form_url(page.url), wait_until="domcontentloaded", timeout=45000)
        for _ in range(12):   # some forms take a few seconds to appear
            if any(fr.locator("input[type=file]").count() for fr in page.frames):
                break
            page.wait_for_timeout(1000)
        page.wait_for_timeout(1000)
        out["frame"], out["missing"], out["why"] = auto_fill(page, profile, job, saved)
    except Exception as e:
        out.update(state="retry", why="didn't load: " + str(e).splitlines()[0][:120])
        return out
    out["state"] = "hand" if out["why"] else "questions" if out["missing"] else "ready"
    return out


def form_url(url):
    """Go straight to the form on sites that keep it on its own page."""
    base = url.split("?")[0].rstrip("/")
    if "jobs.ashbyhq.com" in url and not base.endswith("/application"):
        return base + "/application"
    if "jobs.lever.co" in url and not base.endswith("/apply"):
        return base + "/apply"
    if "jobs.jobvite.com" in url and not base.endswith("/apply"):
        return base + "/apply"
    return url

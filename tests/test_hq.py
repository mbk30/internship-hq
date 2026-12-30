import io, os, tempfile, unittest, zipfile
from datetime import date, datetime, timedelta

os.environ["HQ_DATA"] = tempfile.mkdtemp()
from hq import engine, runner, server, store  # noqa: E402

PROFILE = dict(first_name="A", last_name="B", full_name="A B", email="a@b.c", phone="1", linkedin="", github="", website="", school="NYU", degree="BS", major="DS",
               grad_month="May", grad_year="2028", city="New York", needs_sponsorship="Yes", resumes=dict(ai="a.pdf", analytics="b.pdf"),
               search=dict(max_age_days=45, max_per_company=3, skip_companies=["Nope"]))


def listing(**kw):
    return {**dict(company_name="Co", title="Data Science Intern", url="https://jobs.lever.co/co/1", locations=["New York, NY"], active=True, date_posted=datetime.now().timestamp(), terms=["Summer 2027"]), **kw}


class Tests(unittest.TestCase):
    def setUp(self):
        store.save_profile(PROFILE)
        for t in ("roles", "events", "answers", "todos", "meta"):
            store.run(f"delete from {t}")

    def test_only_fitting_roles_are_added_once(self):
        rows = [listing(), listing(url="https://x.y/2", title="PhD Data Intern"), listing(url="https://x.y/3", locations=["Austin, TX"]), listing(url="https://x.y/4", company_name="Nope")]
        self.assertEqual(store.add_listings(rows), 1)
        self.assertEqual(store.add_listings(rows), 0)

    def test_taken_down_roles_close_but_applied_ones_stay(self):
        store.add_listings([listing(), listing(url="https://jobs.lever.co/co/2", company_name="Two")])
        store.move("https://jobs.lever.co/co/2", "applied")
        store.add_listings([listing(url="https://x.y/9", company_name="Nine")])
        self.assertEqual(store.role("https://jobs.lever.co/co/1")["stage"], "closed")
        self.assertEqual(store.role("https://jobs.lever.co/co/2")["stage"], "applied")

    def test_applying_sets_date_and_follow_up(self):
        store.put(store.blank(url="u", company="Co", title="T"))
        store.move("u", "applied")
        r = store.role("u")
        self.assertEqual((r["applied_on"], r["due_what"]), (date.today().isoformat(), "Follow up"))
        store.move("u", "shortlist")
        self.assertEqual((store.role("u")["applied_on"], store.role("u")["due"]), ("", ""))

    def test_lanes(self):
        r = store.blank(url="https://jobs.lever.co/a/1", form="questions", missing=[dict(key="k", rejected="")])
        self.assertEqual(runner.lane(r, {}), "questions")
        self.assertEqual(runner.lane(r, dict(k=dict(answer="Yes"))), "open")
        self.assertEqual(runner.lane({**r, "missing": [dict(key="k", rejected="Yes")]}, dict(k=dict(answer="Yes"))), "questions")
        self.assertEqual(runner.lane(store.blank(url="https://x.myworkdayjobs.com/1"), {}), "yours")

    def test_sensitive_questions_are_left_to_the_user(self):
        f = lambda q, t="select": engine.answer(dict(label=q, group="", name="", type=t), PROFILE)
        self.assertEqual(f("Do you require visa sponsorship?"), "Yes")
        for q in ("Can you work without needing sponsorship?", "Are you legally authorized to work in the US?", "Gender", "I agree to the terms"):
            self.assertIsNone(f(q), q)

    def test_changing_an_answer_refills_ready_forms(self):
        store.put(store.blank(url="u", stage="shortlist", form="ready"))
        store.put_answer("k", dict(answer="No", question="k", options=[], company="Co", url=""))
        server.act("answer", dict(key="k", answer="Yes"))
        self.assertEqual(store.role("u")["form"], "")

    def test_todos_prep_and_reminders(self):
        store.put(store.blank(url="u", company="Co", due="2027-01-05", due_what="Interview"))
        server.act("prep", dict(url="u")); server.act("prep", dict(url="u"))
        self.assertEqual(len(store.todos()), len(store.PREP))
        i = store.todos()[0]["id"]
        server.act("todo", dict(id=i, done=True, day="2027-01-04"))
        self.assertEqual((bool(store.todos()[0]["done"]), store.todos()[0]["day"]), (True, "2027-01-04"))
        server.act("did", dict(url="u"))
        self.assertEqual(store.role("u")["due"], "")
        server.act("meta", dict(key="look", value=dict(theme="forest")))
        self.assertEqual(server.snapshot()["look"], dict(theme="forest"))

    def test_import_adds_updates_and_never_goes_back(self):
        store.put(store.blank(url="https://x.y/1", company="Acme", title="Data Intern", stage="new"))
        store.put(store.blank(url="https://x.y/2", company="Beta", title="AI Intern", stage="interview"))
        old = (date.today() - timedelta(days=60)).isoformat()
        got = store.bring([dict(company="Acme", title="Data Intern", url="https://www.linkedin.com/jobs/view/1/", stage="applied", date=old, source="LinkedIn"),
                           dict(company="Beta", title="AI Intern", stage="applied"), dict(company="New Co", title="ML Intern", source="Handshake", due="2027-02-01"), dict(company="", title="x")])
        self.assertEqual(got, (1, 1))
        a = store.role("https://x.y/1")
        self.assertEqual((a["stage"], a["applied_on"], a["due"]), ("applied", old, ""))
        self.assertEqual(store.role("https://x.y/2")["stage"], "interview")
        n = next(r for r in store.roles() if r["company"] == "New Co")
        self.assertEqual((n["stage"], n["due"], runner.lane(n, {})), ("shortlist", "2027-02-01", "yours"))

    def test_bot_never_opens_linkedin_or_handshake(self):
        for u in ("https://www.linkedin.com/jobs/view/1/", "https://nyu.joinhandshake.com/jobs/2"):
            store.put(store.blank(url=u, company="C", title="T", stage="shortlist"))
            for k in ("fill", "together", "send"):
                r = runner.Runner()
                r.browse(k, [u])
                self.assertEqual(r.note, "Nothing to do right now.")
        self.assertEqual(engine.board("https://linkedin.com.evil.example/x"), "")

    def test_company_form_keeps_history(self):
        u = "https://nyu.joinhandshake.com/jobs/2"
        store.bring([dict(company="C", title="T", url=u, source="Handshake")])
        store.add_todo("x", u)
        self.assertIsNone(server.act("relink", dict(url=u, to="https://jobs.lever.co/c/1")))
        r = store.role("https://jobs.lever.co/c/1")
        self.assertEqual((r["origin"], r["source"], runner.lane(r, {}), store.todos()[0]["url"], store.role(u)), (u, "Handshake", "open", r["url"], None))
        self.assertEqual(len(store.events()[r["url"]]), 2)

    def test_linkedin_export(self):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("Jobs/Job Applications.csv", 'Application Date,Contact Email,Company Name,Job Title,Job Url\n"12/3/26, 5:14 PM",a@b.c,"Acme, Inc.",Data Intern,http://www.linkedin.com/jobs/view/11\n')
            z.writestr("Jobs/Saved Jobs.csv", "Notes:\n\nSaved Date,Job Url,Job Title,Company Name\n\"12/1/26, 1:00 AM\",https://www.linkedin.com/jobs/view/12,ML Intern,Beta\n12/1/26,https://www.linkedin.com/jobs/view/11,Data Intern,Acme\n")
            z.writestr("messages.csv", "private")
        rows = store.read_export("x.zip", b.getvalue())
        self.assertEqual([(r["company"], r["stage"], r["date"]) for r in rows], [("Acme, Inc.", "applied", "2026-12-03"), ("Beta", "shortlist", "2026-12-01")])

    def test_resumes_keep_their_file_name_and_replace(self):
        k = store.add_resume("Software", "Jo_Resume.pdf", b"%PDF-1")
        self.assertEqual(store.profile()["resumes"][k], "resumes/software/Jo_Resume.pdf")
        self.assertEqual([store.choose_resume("C", t) for t in ("Software Engineer Intern", "Software Engineer Intern, AI", "Data Analyst Intern")], ["software", "ai", "analytics"])
        store.put(store.blank(url="u", company="C", title="T", stage="shortlist", form="ready", resume=k))
        self.assertEqual(store.add_resume("software", "../../x/New.pdf", b"%PDF-2"), k)
        self.assertEqual((store.profile()["resumes"][k], store.role("u")["form"]), ("resumes/software/New.pdf", ""))
        self.assertRaises(ValueError, store.add_resume, "Bad", "a.pdf", b"PK")

    def test_bad_links_are_refused(self):
        self.assertTrue(server.act("add", dict(url="javascript:alert(1)", company="a", title="b")))
        self.assertIsNone(server.act("add", dict(url="https://a.com/b", company="a", title="b")))


if __name__ == "__main__":
    unittest.main()

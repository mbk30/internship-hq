# Internship HQ

A small app that runs on your own computer and helps you find, fill in, send and track internship applications.

- **Dashboard** shows the one thing to do next, what's coming up, and where every application stands.
- **Discover** shows new roles one at a time. Right arrow shortlists, left arrow skips.
- **Job boards** takes jobs you copy and paste from Handshake or LinkedIn, and LinkedIn's own data export. The app never opens, reads or signs in to those sites, because both ban automated tools.
- **Apply** is where the bot fills in forms on your shortlist, asks what it doesn't know, and sends the ones you choose.
- **Applications** has a page for every role (journey, tasks, interview prep, notes, history) and a board you can drag cards across.
- **Calendar** holds interviews, closing dates, follow-ups and tasks. Drag to reschedule.
- **Reports** shows what you've sent, what came back and who to follow up with. Exports to a spreadsheet.
- **Shortcuts**: Cmd K searches everything, Shift T opens today's to-do, Shift N opens notes, 1 to 8 switch screens.

## Install or update

    python3 install.py

It installs to `~/Internship HQ`, keeps your data, and creates `Internship HQ.app` in your home Applications folder. It needs Python 3.10+ and Google Chrome.

## First time

Put your name, email, school and graduation date in `data/profile.json` (it starts blank), then add your resume under Settings. Everything else is asked for inside the app.

## What it will not do

It never sends an application you didn't tick. It doesn't solve CAPTCHAs, enter security codes, sign in, or accept legal agreements. It keeps the window open and waits for you instead. Work authorization is answered only in the exact words you saved.

## How it's built

| File | Job |
|---|---|
| `hq/engine.py` | Reads the public job lists, scores roles, reads and fills in Greenhouse, Lever and Ashby forms (Playwright) |
| `hq/runner.py` | Runs one job at a time in the background, reports progress, waits for the user when a site needs them |
| `hq/store.py` | SQLite storage for roles, history and answers |
| `hq/server.py` | Local web server (Python standard library). Only this computer can reach it, and each run has its own secret token |
| `hq/web/` | The interface: plain HTML, CSS and JavaScript |
| `tests/` | Run with `python3 -m unittest` |

Design choices worth knowing: Submit is recorded before it is pressed, so a crash can't cause a double application. "Applied" is only set when the site confirms it or you say so.

Job lists: [SimplifyJobs](https://github.com/SimplifyJobs/Summer2027-Internships) and [vanshb03](https://github.com/vanshb03/Summer2027-Internships).

`data/` and `starter/` hold your personal details and resumes. Git ignores both, so keep it that way if you publish this.

The layout takes ideas from [case-file](https://github.com/Abdsqb/case-file). The code and visuals here are written from scratch.

"""Installs Internship HQ into your home folder and makes a Mac app you can double-click.

    python3 install.py                 install or update (your data is kept)
    python3 install.py /path/to/old    also bring in data from an earlier bot folder
"""
import json, os, plistlib, re, shutil, subprocess, sys, time
import urllib.request as web
from pathlib import Path

HERE = Path(__file__).resolve().parent
HOME = Path.home() / "Internship HQ"
APP = Path.home() / "Applications" / "Internship HQ.app"
OLD = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / "Downloads" / "internship_bot"


def close_running():
    """Quit a copy that's open, so the new version takes over. Never interrupts the bot mid-application."""
    first = int(os.environ.get("HQ_PORT", 8777))
    for port in range(first, first + 4):
        at = f"http://127.0.0.1:{port}"
        try:
            with web.urlopen(at + "/hello", timeout=1) as r:
                if json.load(r).get("app") != "internship-hq":
                    continue
            with web.urlopen(at + "/app.js", timeout=3) as r:
                key = {"X-Token": re.search(r"const T = '([^']+)'", r.read().decode()).group(1)}
            with web.urlopen(web.Request(at + "/api/state", headers=key), timeout=5) as r:
                busy = json.load(r)["run"]["kind"]
        except (OSError, ValueError, AttributeError):
            continue
        if busy:
            sys.exit("Internship HQ is in the middle of something. Wait for it to finish or press Stop, then run this again.")
        web.urlopen(web.Request(at + "/api/quit", data=b"{}", headers=key), timeout=5).close()
        time.sleep(1.5)
        print("Closed the version that was open. You can shut its old window.")


def copy_code():
    HOME.mkdir(exist_ok=True)
    if HERE != HOME:
        for d in ("hq", "tests", "starter.example") + (("starter",) if (HERE / "starter").exists() else ()):
            shutil.rmtree(HOME / d, ignore_errors=True)
            shutil.copytree(HERE / d, HOME / d, ignore=shutil.ignore_patterns("__pycache__"))
        for f in ("run.py", "install.py", "requirements.txt", "README.md", "icon.icns", ".gitignore"):
            shutil.copy(HERE / f, HOME / f)


def bring_data():
    sys.path.insert(0, str(HOME))
    from hq import engine, store
    if (engine.DATA / "hq.db").exists():
        shutil.copy(engine.DATA / "hq.db", engine.DATA / "hq-before-update.db")
        return "Kept the data you already have."
    shutil.copytree(HOME / ("starter" if (HOME / "starter").exists() else "starter.example"), engine.DATA, dirs_exist_ok=True)
    if OLD.is_dir():
        return f"Brought over {store.bring_in(OLD)} roles, plus your answers and details, from {OLD.name}."
    store.roles()
    return "Started fresh. Open Discover and press Find new roles."


def add_extras():
    """Resumes made for you since the last version, each added once along with the role it was written for."""
    from hq import store
    f = HOME / "starter" / "extras.json"
    for x in json.loads(f.read_text(encoding="utf-8")) if f.exists() else []:
        if any(r["key"] == x["key"] for r in store.resumes()):
            continue
        key = store.add_resume(x["name"], Path(x["file"]).name, (HOME / "starter" / x["file"]).read_bytes())
        job = x["role"]
        old = next((r for r in store.roles() if job["id"] in r["url"] + r.get("origin", "") or r["company"].lower() == job["company"].lower()), None)
        if not old:
            store.bring([{k: v for k, v in job.items() if k != "id"}])
            old = store.role(job["url"])
        if old["stage"] in ("new", "shortlist"):
            store.update(old["url"], f"Set to use your {x['name']} resume", resume=key, form="", why="", missing=[])
        print(f"Added your {x['name']} resume and set {old['company']} to use it.")


def make_app():
    shutil.rmtree(APP, ignore_errors=True)
    (APP / "Contents" / "MacOS").mkdir(parents=True)
    (APP / "Contents" / "Resources").mkdir()
    with (APP / "Contents" / "Info.plist").open("wb") as f:
        plistlib.dump(dict(CFBundleName="Internship HQ", CFBundleIdentifier="local.internship-hq", CFBundleExecutable="open-hq", CFBundleIconFile="icon",
                           CFBundlePackageType="APPL", CFBundleShortVersionString="2.0"), f)
    shutil.copy(HOME / "icon.icns", APP / "Contents" / "Resources" / "icon.icns")
    x = APP / "Contents" / "MacOS" / "open-hq"
    # Starts the app in the background and exits, so clicking the icon again just reopens the window.
    x.write_text(f'#!/bin/sh\ncd "{HOME}" || exit 1\nnohup "{sys.executable}" run.py > hq.log 2>&1 &\n')
    x.chmod(0o755)


if __name__ == "__main__":
    if sys.version_info < (3, 10):
        sys.exit("This needs Python 3.10 or newer.")
    try:
        import playwright  # noqa: F401
    except ImportError:
        subprocess.run([sys.executable, "-m", "pip", "install", "-r", str(HERE / "requirements.txt")], check=True)
    close_running()
    copy_code()
    print(bring_data())
    add_extras()
    if sys.platform == "darwin":
        make_app()
        print("\nInstalled. Next time, press Cmd+Space, type Internship HQ and press Return.")
        if not os.environ.get("HQ_QUIET"):
            subprocess.run([str(APP / "Contents" / "MacOS" / "open-hq")])
    else:
        print(f'\nInstalled in {HOME}. Start it with: python3 run.py')

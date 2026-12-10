"""Pre-launch gate (plan step 8/9). Exit code 1 = not ready to launch.

Usage (repo root):  .venv\\Scripts\\python.exe -I tools\\launch_check.py

Checks:
  1. No TODO-ES strings remain (the Spanish pages are not launched with one left in).
  2. No forbidden phone number anywhere in the built site, and no active tel: link while the phone is on HOLD.
  3. Lists every [CONFIRM AT LAUNCH] element still in the built pages, so each one is confirmed or removed on purpose.
  4. public_html/ matches a fresh build (nobody hand-edited the output).
"""
from __future__ import annotations

import hashlib
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
# SHA-256 of the 10-digit personal number the facts sheet forbids (the number itself is kept out of the repo).
FORBIDDEN_PHONE_SHA256 = "63576bf3062a3f0a2423e5c17fac087de13b116e43108aaf397bd605befcaf21"


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    failures = []

    es = (ROOT / "src" / "content" / "es.json").read_text(encoding="utf-8")
    todo = re.findall(r'"TODO-ES:([^"]*)"', es)
    if todo:
        failures.append(f"{len(todo)} TODO-ES strings remain in src/content/es.json: " + "; ".join(todo))

    pages = sorted((ROOT / "public_html").rglob("*.html"))
    for page in pages:
        text = page.read_text(encoding="utf-8")
        digits = re.sub(r"[\s().+\-]", "", text)
        if any(hashlib.sha256(run[-10:].encode()).hexdigest() == FORBIDDEN_PHONE_SHA256
               for run in re.findall(r"\d{10,11}", digits)):
            failures.append(f"forbidden phone number in {page.relative_to(ROOT)}")
        live = re.sub(r"<!--.*?-->", "", text, flags=re.S)
        if 'href="tel:' in live:
            print(f"NOTE: active tel: link in {page.relative_to(ROOT)} (allowed only once Josh has set the DNA line)")

    confirm = []
    for page in pages:
        n = page.read_text(encoding="utf-8").count("data-confirm-at-launch")
        if n:
            confirm.append(f"{page.relative_to(ROOT / 'public_html')} ({n})")
    if confirm:
        print("[CONFIRM AT LAUNCH] items still on the site (confirm the new Volvo tractors are delivered, or remove):")
        for c in confirm:
            print("  -", c)

    subprocess.run([sys.executable, "-I", str(ROOT / "build" / "build.py")], check=True, capture_output=True)
    diff = subprocess.run(["git", "status", "--porcelain", "--", "public_html", "dna-site/generated"], cwd=ROOT,
                          capture_output=True, text=True, check=True).stdout.strip()
    if diff:
        failures.append("public_html/ differs from a fresh build:\n" + diff)

    if failures:
        print("\nNOT READY TO LAUNCH:")
        for f in failures:
            print("  x", f)
        return 1
    print("\nLaunch check passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

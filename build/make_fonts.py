"""Dev-only: subset the Barlow TTFs into the self-hosted WOFF2 files.

Usage (from the repo root):
    .venv\\Scripts\\python.exe -I build\\make_fonts.py <folder with the google/fonts TTFs>

Source: https://github.com/google/fonts/tree/main/ofl/barlow and .../ofl/barlowcondensed (SIL OFL 1.1).
Subset: Basic Latin + Latin-1 Supplement + General Punctuation (spec section 6).
"""
import pathlib
import sys

from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "static" / "fonts"

FILES = {
    "Barlow-Regular.ttf": "barlow-400.woff2",
    "Barlow-Medium.ttf": "barlow-500.woff2",
    "Barlow-SemiBold.ttf": "barlow-600.woff2",
    "Barlow-Bold.ttf": "barlow-700.woff2",
    "BarlowCondensed-Bold.ttf": "barlow-condensed-700.woff2",
    "BarlowCondensed-BoldItalic.ttf": "barlow-condensed-700-italic.woff2",
    "BarlowCondensed-ExtraBoldItalic.ttf": "barlow-condensed-800-italic.woff2",
}
UNICODES = "U+0000-007F,U+0080-00FF,U+2000-206F"


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    src = pathlib.Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    for ttf, woff2 in FILES.items():
        args = [
            str(src / ttf),
            f"--unicodes={UNICODES}",
            "--flavor=woff2",
            "--layout-features=kern,liga,calt,ccmp,locl,mark,mkmk",
            "--no-hinting",
            "--desubroutinize",
            f"--output-file={OUT / woff2}",
        ]
        subset.main(args)
        print(f"{woff2}: {(OUT / woff2).stat().st_size} B")
    (OUT / "OFL.txt").write_bytes((src / "OFL.txt").read_bytes())


if __name__ == "__main__":
    main()

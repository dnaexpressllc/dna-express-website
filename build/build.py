"""Dev-only site generator: src/ -> public_html/ (plain static files) + dna-site/generated/messages.json.

Usage (repo root):   .venv\\Scripts\\python.exe -I build\\build.py
Env:  SITE_YEAR  overrides the footer year (default: the build date's year, per Josh 12/10).

Nothing here runs on the server. The output folder is committed and is what gets uploaded.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import os
import pathlib
import re
import shutil
import sys

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from markupsafe import Markup, escape

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
OUT = ROOT / "public_html"
GEN = ROOT / "dna-site" / "generated"

ORIGIN = "https://dnaexpressllc.com"
EMAIL = "sales@dnaexpressllc.com"
INTELLIAPP = "https://intelliapp.driverapponline.com/c/4135577?uri_b=ia_4135577_1501846678"
# Spec A7. Re-check the format at launch (facts sheet section 1).
SAFER = ("https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot"
         "&query_param=USDOT&query_string=7558013")
PRIVACY_UPDATED = dt.date(2026, 12, 10)
MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre",
             "noviembre", "diciembre"]

# page key -> (template, EN path, ES path)
PAGES = {
    "home": ("home.html", "/", "/es/"),
    "ship": ("ship.html", "/ship/", "/es/fletes/"),
    "drive": ("drive.html", "/drive/", "/es/operadores/"),
    "about": ("about.html", "/about/", "/es/nosotros/"),
    "contact": ("contact.html", "/contact/", "/es/contacto/"),
    "privacy": ("privacy.html", "/privacy/", "/es/privacidad/"),
    "404": ("404.html", "/404.html", "/es/404.html"),
}
FORM_PAGES = {"home", "ship", "contact"}
TODO_PREFIX = "TODO-ES:"


def file_hash(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:10]


def out_file(url_path: str) -> pathlib.Path:
    rel = url_path.lstrip("/")
    if url_path.endswith("/"):
        rel += "index.html"
    return OUT / rel


class Builder:
    def __init__(self) -> None:
        self.year = int(os.environ.get("SITE_YEAR") or dt.date.today().year)
        self.content = {lang: json.loads((SRC / "content" / f"{lang}.json").read_text(encoding="utf-8"))
                        for lang in ("en", "es")}
        self.todo: set[str] = set()
        self.assets: dict[str, str] = {}
        self.env = Environment(
            loader=FileSystemLoader([str(SRC / "templates"), str(SRC / "templates" / "pages")]),
            autoescape=select_autoescape(["html"]),
            undefined=StrictUndefined,
            trim_blocks=True,
            lstrip_blocks=True,
        )

    # ---------- helpers exposed to templates ----------
    def t(self, s: str) -> str:
        if not isinstance(s, str):
            raise TypeError(f"expected str, got {s!r}")
        if s.startswith(TODO_PREFIX):
            self.todo.add(s)
            return s[len(TODO_PREFIX):]
        return s

    def make_rich(self, lang: str):
        def rich(s: str) -> Markup:
            text = str(escape(self.t(s)))
            text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)

            def link(mo: re.Match) -> str:
                return f'<a href="{PAGES[mo.group(2)][1 if lang == "en" else 2]}">{mo.group(1)}</a>'

            text = re.sub(r"\[([^\]]+)\]\(([a-z0-9]+)\)", link, text)
            return Markup(text)
        return rich

    def asset(self, rel: str) -> str:
        return f"/assets/{rel}?v={self.assets[rel]}"

    # ---------- steps ----------
    def copy_static(self) -> None:
        # Empty the folder rather than deleting it (a dev server may be using it as its working directory).
        OUT.mkdir(exist_ok=True)
        for child in OUT.iterdir():
            shutil.rmtree(child) if child.is_dir() else child.unlink()
        static = SRC / "static"
        for sub in ("fonts", "img", "js"):
            for f in sorted((static / sub).iterdir()):
                target = OUT / "assets" / sub / f.name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(f, target)
                self.assets[f"{sub}/{f.name}"] = file_hash(f)
        # CSS: version the font URLs too, so they match the <link rel=preload> URLs exactly (no double download).
        css_src = (static / "css" / "site.css").read_text(encoding="utf-8")
        css = re.sub(r'url\("\.\./fonts/([^"?]+)"\)',
                     lambda mo: f'url("../fonts/{mo.group(1)}?v={self.assets["fonts/" + mo.group(1)]}")', css_src)
        target = OUT / "assets" / "css" / "site.css"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(css, encoding="utf-8", newline="\n")
        self.assets["css/site.css"] = hashlib.sha256(css.encode("utf-8")).hexdigest()[:10]
        for f in sorted((static / "icons").iterdir()):
            shutil.copyfile(f, OUT / f.name)
        root = SRC / "root"
        for f in sorted(root.rglob("*")):
            if f.is_file():
                target = OUT / f.relative_to(root)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(f, target)

    def jsonld(self, key: str, lang: str, L: dict) -> list[str]:
        blocks = []
        if key == "home":
            blocks.append({
                "@context": "https://schema.org",
                "@type": "Organization",
                "name": "DNA Express LLC",
                "alternateName": "DNA Express",
                "url": ORIGIN + PAGES["home"][1 if lang == "en" else 2],
                "logo": ORIGIN + "/icon-512.png",
                "email": EMAIL,
                "address": {"@type": "PostalAddress", "streetAddress": "13770 Nayarit Dr", "addressLocality": "El Paso",
                            "addressRegion": "TX", "postalCode": "79928", "addressCountry": "US"},
                "identifier": [
                    {"@type": "PropertyValue", "propertyID": "USDOT", "value": "7558013"},
                    {"@type": "PropertyValue", "propertyID": "MC", "value": "MC-65572040"},
                ],
            })
        if key in ("ship", "drive"):
            items = []
            for item in L["pages"][key]["faq"]:
                if item.get("a_confirm"):
                    answer = self.t(item["a_confirm"]) + self.t(item["a_after"])
                else:
                    answer = re.sub(r"\*\*(.+?)\*\*", r"\1", self.t(item["a"]))
                items.append({"@type": "Question", "name": self.t(item["q"]),
                              "acceptedAnswer": {"@type": "Answer", "text": answer}})
            blocks.append({"@context": "https://schema.org", "@type": "FAQPage", "inLanguage": lang, "mainEntity": items})
        return [json.dumps(b, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") for b in blocks]

    def render_pages(self) -> list[str]:
        written = []
        for lang in ("en", "es"):
            L = self.content[lang]
            idx = 1 if lang == "en" else 2
            date = PRIVACY_UPDATED
            privacy_date = (f"{date:%B} {date.day}, {date.year}" if lang == "en"
                            else f"{date.day} de {MONTHS_ES[date.month - 1]} de {date.year}")
            for key, (tpl, en_path, es_path) in PAGES.items():
                path = en_path if lang == "en" else es_path
                ctx = {
                    "lang": lang, "L": L, "page": L["pages"][key], "page_key": key,
                    "t": self.t, "rich": self.make_rich(lang), "asset": self.asset,
                    "url": lambda k, _i=idx: PAGES[k][_i],
                    "canonical": ORIGIN + path,
                    "alt_en": ORIGIN + en_path, "alt_es": ORIGIN + es_path,
                    "alt_en_path": en_path, "alt_es_path": es_path,
                    "noindex": False,  # real misses get HTTP 404 from Apache; /404.html is in no sitemap or link
                    "quote_href": "#quote" if key in FORM_PAGES else PAGES["ship"][idx] + "#quote",
                    "intelliapp": INTELLIAPP, "safer": SAFER, "email": EMAIL,
                    "copyright": self.t(L["site"]["footer"]["copyright"]).replace("{year}", str(self.year)),
                    "privacy_date": privacy_date,
                    "jsonld": self.jsonld(key, lang, L),
                }
                html_text = self.env.get_template(tpl).render(**ctx)
                html_text = re.sub(r"\n\s*\n+", "\n", html_text)
                target = out_file(path)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(html_text, encoding="utf-8", newline="\n")
                written.append(path)
        return written

    def sitemap_and_robots(self) -> None:
        rows = []
        for key, (_, en_path, es_path) in PAGES.items():
            if key == "404":
                continue
            for path in (en_path, es_path):
                rows.append(
                    f"  <url>\n    <loc>{ORIGIN}{path}</loc>\n"
                    f'    <xhtml:link rel="alternate" hreflang="en" href="{ORIGIN}{en_path}"/>\n'
                    f'    <xhtml:link rel="alternate" hreflang="es" href="{ORIGIN}{es_path}"/>\n'
                    f'    <xhtml:link rel="alternate" hreflang="x-default" href="{ORIGIN}{en_path}"/>\n  </url>'
                )
        (OUT / "sitemap.xml").write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
            + "\n".join(rows) + "\n</urlset>\n", encoding="utf-8", newline="\n")
        (OUT / "robots.txt").write_text(
            f"User-agent: *\nDisallow: /api/\n\nSitemap: {ORIGIN}/sitemap.xml\n", encoding="utf-8", newline="\n")

    def messages(self) -> None:
        out = {}
        for lang in ("en", "es"):
            F = self.content[lang]["form"]
            text404 = self.t(self.content[lang]["pages"]["404"]["text"])
            back = re.search(r"\[([^\]]+)\]\(home\)", text404).group(1)
            out[lang] = {"title": "DNA Express", "success": self.t(F["success"]), "failure": self.t(F["failure"]),
                         "rate": self.t(F["rate"]), "back": back}
        GEN.mkdir(parents=True, exist_ok=True)
        (GEN / "messages.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
                                           newline="\n")

    def run(self) -> None:
        self.copy_static()
        pages = self.render_pages()
        self.sitemap_and_robots()
        self.messages()
        print(f"built {len(pages)} pages into {OUT.relative_to(ROOT)} (footer year {self.year})")
        if self.todo:
            print(f"TODO-ES strings still untranslated ({len(self.todo)}); the Spanish pages are not launch-ready:")
            for s in sorted(self.todo):
                print("  -", html.unescape(s[len(TODO_PREFIX):]))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    Builder().run()

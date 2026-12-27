#!/usr/bin/env python3
"""Builds the page: src/<lang>/*.js + shell.html -> one self-contained HTML file per language.

en -> docs/index.html, ru -> docs/ru/index.html
"""
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
PARTS = ["core.js", "data1.js", "data2.js", "variants.js", "data3.js", "data4.js", "sims.js", "app.js"]
TARGETS = {"en": "index.html", "ru": os.path.join("ru", "index.html")}


def read(lang, name):
    with open(os.path.join(ROOT, "src", lang, name), encoding="utf-8") as f:
        return f.read()


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


for lang, target in TARGETS.items():
    js = "\n".join(read(lang, name) for name in PARTS)
    assert "</script" not in js, "page code must not contain a closing script tag"
    html = read(lang, "shell.html").replace("//@@JS@@", js)
    write(os.path.join(ROOT, "docs", target), html)
    write(os.path.join(ROOT, "build", lang + ".js"), js)  # only for tests/logic.js
    print("docs/%s: %d KB" % (target, len(html.encode()) // 1024))

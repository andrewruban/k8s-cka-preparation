#!/usr/bin/env python3
"""Собирает страницу: src/*.js + src/shell.html -> docs/index.html (один самодостаточный файл)."""
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
PARTS = ["core.js", "data1.js", "data2.js", "variants.js", "data3.js", "data4.js", "sims.js", "app.js"]


def read(name):
    with open(os.path.join(ROOT, "src", name), encoding="utf-8") as f:
        return f.read()


js = "\n".join(read(n) for n in PARTS)
assert "</script" not in js, "в коде страницы не должно быть закрывающего тега script"
html = read("shell.html").replace("//@@JS@@", js)

os.makedirs(os.path.join(ROOT, "docs"), exist_ok=True)
os.makedirs(os.path.join(ROOT, "build"), exist_ok=True)
with open(os.path.join(ROOT, "docs", "index.html"), "w", encoding="utf-8") as f:
    f.write(html)
with open(os.path.join(ROOT, "build", "page.js"), "w", encoding="utf-8") as f:
    f.write(js)  # нужен только тесту tests/logic.js
print("docs/index.html: %d КБ" % (len(html.encode()) // 1024))

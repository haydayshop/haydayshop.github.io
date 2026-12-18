#!/usr/bin/env python3
"""Kiem tra inventory.json khop voi danh sach mon trong index.html. Chay tren CircleCI."""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent
html = (root / "index.html").read_text(encoding="utf-8")
inv = json.loads((root / "inventory.json").read_text(encoding="utf-8"))
items = re.findall(r"\['([a-z]\d+)','([a-z]+)','([^']+)',(\d+),'([^']+)'", html)
if not items:
    sys.exit("Khong tim thay danh sach mon trong index.html")
goods = {i for i, cat, *_ in items}  # gom ca dich vu farm s01-s08
stock = inv.get("stock")
if not isinstance(stock, dict):
    sys.exit("inventory.json thieu truong stock")
errors = []
for id_ in sorted(set(stock) - goods):
    errors.append(f"Ma mon la trong kho: {id_}")
for id_ in sorted(goods - set(stock)):
    errors.append(f"Thieu mon trong kho: {id_}")
for id_, v in stock.items():
    if v is not None and not (isinstance(v, int) and not isinstance(v, bool) and v >= 0):
        errors.append(f"So kho khong hop le cho {id_}: {v!r}")
if "inventory.json" not in html or "stockOf" not in html:
    errors.append("index.html chua nap inventory.json")
# Trang tool noi bo + Apps Script tru kho phai co mat va khop danh sach mon
tool_path = root / "tool.html"
if not tool_path.exists():
    errors.append("Thieu tool.html")
else:
    tool = tool_path.read_text(encoding="utf-8")
    if 'name="robots" content="noindex' not in tool:
        errors.append("tool.html thieu meta noindex")
    for id_ in sorted(goods):
        if f'"{id_}"' not in tool:
            errors.append(f"tool.html thieu mon {id_}")
    if "tool.html" in html:
        errors.append("index.html khong duoc chua link toi tool.html (trang noi bo)")
code_gs = root / "apps-script" / "Code.gs"
if not code_gs.exists():
    errors.append("Thieu apps-script/Code.gs")
elif "ADMIN_PASSWORD" not in code_gs.read_text(encoding="utf-8"):
    errors.append("Code.gs thieu ADMIN_PASSWORD")
if errors:
    print("\n".join(errors)); sys.exit(1)
known = sum(1 for v in stock.values() if v is not None)
print(f"OK: {len(goods)} mon co kho, {known} mon da co so luong, {len(stock)-known} mon chua cap nhat")

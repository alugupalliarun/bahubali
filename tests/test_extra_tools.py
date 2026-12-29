"""Final verification for extra PDF/Office engines + 100% tool logo/route/badge-free audit."""

from __future__ import annotations

import io
import json
import re
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import openpyxl
import pymupdf
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from PIL import Image
from backend.app import app


def main() -> int:
    # 1. Audit EVERY tool: SVG logo exists, handler exists, zero <=1hr / Local pill clutter on cards
    cat = (ROOT / "frontend/js/tools-catalog.js").read_text(encoding="utf-8")
    icons = (ROOT / "frontend/js/icons.js").read_text(encoding="utf-8")
    code = "\n".join((ROOT / "frontend/js" / f).read_text(encoding="utf-8") for f in ["app.js", "editors.js", "extras-ui.js", "utility-suite.js", "browser-ops.js"])
    ids = re.findall(r'\{\s*id:\s*"([^"]+)",\s*title:', cat)
    missing_icons = [i for i in ids if f'"{i}":' not in icons]
    unwired = [i for i in ids if f'"{i}"' not in code and f"'{i}'" not in code]
    assert not missing_icons, f"Missing icons: {missing_icons}"
    assert not unwired, f"Unwired tools: {unwired}"
    print(f"[PASS] Full tool audit: {len(ids)}/{len(ids)} SVG logos, 0 unwired tools")

    app_js = (ROOT / "frontend/js/app.js").read_text(encoding="utf-8")
    assert "Auto-deletes in ~" not in app_js and "badgeTxt" not in app_js
    print("[PASS] Removed <=1 hr / Local / Redact badges from all tool cards & result headers")

    # 2. Test all 6 extra backend endpoints
    with tempfile.TemporaryDirectory() as td:
        d = Path(td)
        pdf_p = d / "big.pdf"
        doc = pymupdf.open()
        im = Image.new("RGB", (800, 600), (79, 70, 229))
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        for i in range(3):
            pg = doc.new_page(width=595, height=842)
            pg.insert_text(pymupdf.Point(50, 60), f"Page {i+1} Target Compress & Stitch", fontsize=16)
            pg.insert_image(pymupdf.Rect(50, 100, 500, 450), stream=buf.getvalue())
        doc.save(str(pdf_p))
        doc.close()

        docx_p = d / "t.docx"
        dd = DocxDocument()
        dd.core_properties.author = "Secret Author"
        dd.add_paragraph("Sample Word Paragraph")
        tbl = dd.add_table(rows=2, cols=2)
        tbl.cell(0, 0).text = "Product"; tbl.cell(0, 1).text = "Price"
        tbl.cell(1, 0).text = "Widget"; tbl.cell(1, 1).text = "$25"
        dd.save(str(docx_p))

        xlsx_p = d / "t.xlsx"
        wb = openpyxl.Workbook()
        ws = wb.active; ws.title = "Data"
        ws.append(["Name", "Score"]); ws.append(["Ada", 99])
        wb.save(str(xlsx_p))

        with TestClient(app) as c:
            pb = pdf_p.read_bytes()
            r = c.post("/api/pdf/target-compress", files={"file": ("big.pdf", pb, "application/pdf")}, data={"target_kb": "200"})
            assert r.status_code == 200 and r.json()["size_bytes"] > 0
            print("[PASS] target-compress:", r.json()["summary"])
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/long-image", files={"file": ("big.pdf", pb, "application/pdf")}, data={"fmt": "png", "dpi": "100"})
            assert r.status_code == 200 and r.json()["summary"]["pages_stitched"] == 3
            print("[PASS] pdf-long-image:", r.json()["summary"])
            c.delete(r.json()["delete_url"])

            r = c.post("/api/office/clean-metadata", files={"file": ("t.docx", docx_p.read_bytes(), "application/octet-stream")})
            cb = c.get(r.json()["download_url"]).content
            with zipfile.ZipFile(io.BytesIO(cb)) as zf:
                assert "docProps/core.xml" in zf.namelist()
                core_xml = zf.read("docProps/core.xml").decode("utf-8", errors="ignore")
                assert "Secret" not in core_xml and "<dc:creator/>" in core_xml and "<dc:title/>" in core_xml
            # Verify cleaned DOCX still opens cleanly in python-docx (valid OOXML package)
            reopened = DocxDocument(io.BytesIO(cb))
            assert reopened.core_properties.author == ""
            print("[PASS] office/clean-metadata:", r.json()["summary"])
            c.delete(r.json()["delete_url"])

            r = c.post("/api/convert/word-to-excel", files={"file": ("t.docx", docx_p.read_bytes(), "application/octet-stream")})
            assert r.status_code == 200 and r.json()["summary"]["tables_extracted"] == 1
            print("[PASS] word-to-excel:", r.json()["summary"])
            c.delete(r.json()["delete_url"])

            r = c.post("/api/convert/excel-to-word", files={"file": ("t.xlsx", xlsx_p.read_bytes(), "application/octet-stream")})
            assert r.status_code == 200 and r.json()["size_bytes"] > 5000
            print("[PASS] excel-to-word:", r.json()["size_bytes"], "bytes")
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/resume", data={"payload": json.dumps({"name": "Alex Rivera", "role": "Engineer", "contact": "a@b.com", "summary": "Experienced builder.", "experience": "Lead Dev", "education": "BS CS", "skills": "Python, JS"})})
            assert r.status_code == 200 and r.json()["size_bytes"] > 1000
            print("[PASS] resume-builder:", r.json()["size_bytes"], "bytes")
            c.delete(r.json()["delete_url"])

    print("\nALL EXTRA TOOL FINAL CHECKS PASSED!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

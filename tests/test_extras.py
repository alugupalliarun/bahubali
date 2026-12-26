"""End-to-end verification for ALL extended Jellykit & iHatePDF features in Bahubali."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import pymupdf
from fastapi.testclient import TestClient
from backend.app import app

results: list[tuple[str, str, str]] = []


def rec(name: str, ok: bool, detail: str = "") -> None:
    st = "PASS" if ok else "FAIL"
    results.append((name, st, detail))
    print(f"[{st}] {name}" + (f" — {detail}" if detail else ""))


def main() -> int:
    with tempfile.TemporaryDirectory() as td:
        d = Path(td)

        # Build rich PDF with TOC bookmarks, embedded attachment, fake redaction box, PII, and 4 pages
        pdf_a = d / "a.pdf"
        doc = pymupdf.open()
        for i in range(1, 5):
            pg = doc.new_page(width=595, height=842)
            pg.insert_text(pymupdf.Point(50, 70), f"Chapter {i} Title", fontsize=18, fontname="hebo")
            pg.insert_text(pymupdf.Point(50, 110), f"Body text on page {i}. Keyword: SECTION_{i}. Email: test{i}@example.com", fontsize=11)
            if i == 1:
                # Draw fake black redaction rectangle over selectable text to test Redaction Checker!
                pg.insert_text(pymupdf.Point(50, 200), "FAKE_REDACTED_SECRET", fontsize=12)
                pg.draw_rect(pymupdf.Rect(45, 186, 240, 208), fill=(0, 0, 0), color=(0, 0, 0))
        doc.set_toc([[1, "Intro", 1], [1, "Part Two", 3]])
        doc.embfile_add("hello.txt", b"Embedded attachment payload")
        doc.set_metadata({"author": "Audit User", "title": "Full Suite PDF"})
        doc.save(str(pdf_a))
        doc.close()

        pdf_b = d / "b.pdf"
        db = pymupdf.open()
        for i in range(1, 3):
            pg = db.new_page(width=595, height=842)
            pg.insert_text(pymupdf.Point(50, 70), f"Back Scan {i}", fontsize=14)
        db.save(str(pdf_b))
        db.close()

        with TestClient(app) as c:
            ab = pdf_a.read_bytes()
            bb = pdf_b.read_bytes()

            r = c.post("/api/pdf/alternate-mix", files={"file_a": ("a.pdf", ab, "application/pdf"), "file_b": ("b.pdf", bb, "application/pdf")}, data={"reverse_b": "true"})
            rec("Alternate & Mix PDF", r.status_code == 200 and r.json()["summary"]["pages"] == 6, f"pages={r.json()['summary']['pages']}")
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/flip", files={"file": ("a.pdf", ab, "application/pdf")}, data={"direction": "horizontal"})
            rec("Flip PDF (horizontal)", r.status_code == 200 and r.json()["summary"]["pages"] == 4)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/reverse-dup", files={"file": ("a.pdf", ab, "application/pdf")}, data={"action": "duplicate", "times": "2"})
            rec("Duplicate Pages", r.status_code == 200 and r.json()["summary"]["pages"] == 8)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/reverse-dup", files={"file": ("a.pdf", ab, "application/pdf")}, data={"action": "reverse"})
            rec("Reverse Pages", r.status_code == 200 and r.json()["summary"]["pages"] == 4)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/split-half", files={"file": ("a.pdf", ab, "application/pdf")}, data={"orientation": "vertical"})
            rec("Split PDF in Half", r.status_code == 200 and r.json()["summary"]["output_pages"] == 8)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/split-size", files={"file": ("a.pdf", ab, "application/pdf")}, data={"max_mb": "0.1"})
            rec("Split PDF by Size", r.status_code == 200 and r.json()["summary"]["files"] >= 1)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/split-text", files={"file": ("a.pdf", ab, "application/pdf")}, data={"keyword": "Chapter"})
            rec("Split PDF by Text", r.status_code == 200 and r.json()["summary"]["files"] == 4, f"files={r.json()['summary']['files']}")
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/split-bookmarks", files={"file": ("a.pdf", ab, "application/pdf")})
            rec("Split PDF by Bookmarks", r.status_code == 200 and r.json()["summary"]["files"] == 2, f"files={r.json()['summary']['files']}")
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/n-up", files={"file": ("a.pdf", ab, "application/pdf")}, data={"per_sheet": "4", "border": "true"})
            rec("N-up PDF (4 per sheet)", r.status_code == 200 and r.json()["summary"]["sheets"] == 1)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/booklet", files={"file": ("a.pdf", ab, "application/pdf")})
            rec("Booklet Maker (saddle-stitch)", r.status_code == 200 and r.json()["summary"]["booklet_sheets"] == 2)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/resize-pages", files={"file": ("a.pdf", ab, "application/pdf")}, data={"page_size": "a3", "margin_pt": "20"})
            rec("Resize & Margins PDF", r.status_code == 200 and r.json()["summary"]["pages"] == 4)
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/bates", files={"file": ("a.pdf", ab, "application/pdf")}, data={"prefix": "EXH-", "start_number": "10", "digits": "4"})
            out_b = c.get(r.json()["download_url"]).content
            od = pymupdf.open(stream=out_b, filetype="pdf")
            has_bates = "EXH-0010" in od[0].get_text() and "EXH-0013" in od[3].get_text()
            od.close()
            rec("Bates Numbering", r.status_code == 200 and has_bates, r.json()["summary"]["range"])
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/headers-footers", files={"file": ("a.pdf", ab, "application/pdf")}, data={"header_left": "Bahubali", "footer_center": "Page {page} of {total}"})
            out_hf = c.get(r.json()["download_url"]).content
            od = pymupdf.open(stream=out_hf, filetype="pdf")
            has_hf = "Bahubali" in od[0].get_text() and "Page 1 of 4" in od[0].get_text()
            od.close()
            rec("Headers & Footers", r.status_code == 200 and has_hf)
            c.delete(r.json()["delete_url"])

            for cm in ["dark", "sepia", "contrast"]:
                r = c.post("/api/pdf/color-filter", files={"file": ("a.pdf", ab, "application/pdf")}, data={"mode": cm, "dpi": "100"})
                rec(f"Color Filter ({cm})", r.status_code == 200 and r.json()["summary"]["pages"] == 4)
                c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/to-epub", files={"file": ("a.pdf", ab, "application/pdf")}, data={"title": "My Book", "author": "Tester"})
            eb = c.get(r.json()["download_url"]).content
            with zipfile.ZipFile(io.BytesIO(eb)) as zf:
                rec("PDF to EPUB (valid archive)", r.status_code == 200 and "mimetype" in zf.namelist() and "OEBPS/content.opf" in zf.namelist())
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/extract-attachments", files={"file": ("a.pdf", ab, "application/pdf")})
            az = c.get(r.json()["download_url"]).content
            with zipfile.ZipFile(io.BytesIO(az)) as zf:
                rec("Extract Attachments ZIP", r.status_code == 200 and "hello.txt" in zf.namelist())
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/invoice", data={"payload": json.dumps({"seller": "Acme", "buyer": "Bob", "invoice_no": "INV-99", "currency": "$", "tax_pct": 18, "items": [{"description": "Work", "qty": 2, "rate": 100}]})})
            rec("Invoice Generator PDF", r.status_code == 200 and r.json()["summary"]["total"] == 236.0, f"total={r.json()['summary']['total']}")
            c.delete(r.json()["delete_url"])

            r = c.post("/api/pdf/deep-inspect", files={"file": ("a.pdf", ab, "application/pdf")})
            rep = r.json()["report"]
            rec("Privacy Scanner + Redaction Checker + Size Analyzer", r.status_code == 200 and rep["fake_redaction_warnings"] >= 1 and rep["attachments"] == 1 and rep["risk_level"] == "HIGH", f"risk={rep['risk_level']}, fake_boxes={rep['fake_redaction_warnings']}")

            r = c.post("/api/pdf/chat", files={"file": ("a.pdf", ab, "application/pdf")}, data={"question": "SECTION_3"})
            rec("Ask PDF (Local Passage Search)", r.status_code == 200 and len(r.json()["sources"]) >= 1 and r.json()["sources"][0]["page"] == 3)

            # Change password roundtrip
            r1 = c.post("/api/pdf/protect", files={"file": ("a.pdf", ab, "application/pdf")}, data={"user_password": "OldPass123"})
            enc = c.get(r1.json()["download_url"]).content
            c.delete(r1.json()["delete_url"])
            r2 = c.post("/api/pdf/change-password", files={"file": ("e.pdf", enc, "application/pdf")}, data={"old_password": "OldPass123", "new_password": "NewPass456"})
            enc2 = c.get(r2.json()["download_url"]).content
            c.delete(r2.json()["delete_url"])
            r3 = c.post("/api/pdf/unlock", files={"file": ("e2.pdf", enc2, "application/pdf")}, data={"password": "NewPass456"})
            rec("Change PDF Password (AES-256)", r3.status_code == 200)
            c.delete(r3.json()["delete_url"])

    passed = sum(1 for _, s, _ in results if s == "PASS")
    failed = sum(1 for _, s, _ in results if s == "FAIL")
    print(f"\n=== EXTENDED SUITE SUMMARY: {passed} PASSED, {failed} FAILED out of {len(results)} tests ===")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())

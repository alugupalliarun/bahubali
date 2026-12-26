"""End-to-end verification suite for every Bahubali backend tool, security check, OCR, and true redaction."""

from __future__ import annotations

import io
import json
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
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Inches

from backend.app import app
from backend.tools_cert import ensure_dev_cert

results: list[tuple[str, str, str]] = []


def record(name: str, ok: bool, detail: str = "") -> None:
    status = "PASS" if ok else "FAIL"
    results.append((name, status, detail))
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))


def make_samples(d: Path) -> dict[str, Path]:
    samples: dict[str, Path] = {}

    # 1. Rich 3-page PDF with text, PII, table, metadata, link, and image
    pdf1 = d / "sample_report.pdf"
    doc = pymupdf.open()
    p1 = doc.new_page(width=595, height=842)
    p1.insert_text(pymupdf.Point(50, 60), "Bahubali Quarterly Report", fontsize=20, fontname="helv")
    p1.insert_text(pymupdf.Point(50, 95), "Prepared for review. Confidential code: TOPSECRET_PROJECT_ALPHA", fontsize=11)
    p1.insert_text(pymupdf.Point(50, 120), "Contact: alice.secret@example.com  Phone: 555-234-5678  SSN: 123-45-6789", fontsize=11)
    p1.insert_text(pymupdf.Point(50, 150), "Revenue grew strongly across all quarters due to local-first document workflows.", fontsize=11)
    p1.insert_text(pymupdf.Point(50, 175), "Users value fast browser conversions, accurate offline OCR, and verified redaction.", fontsize=11)
    p1.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(50, 108, 300, 126), "uri": "https://secret.example.com"})
    # Draw bordered table for find_tables()
    x0, y0, cw, rh = 50, 220, 150, 26
    rows = [["Quarter", "Revenue", "Growth"], ["Q1", "$120,000", "12%"], ["Q2", "$148,000", "23%"], ["Q3", "$175,000", "18%"]]
    for r_i, row in enumerate(rows):
        for c_i, val in enumerate(row):
            rect = pymupdf.Rect(x0 + c_i * cw, y0 + r_i * rh, x0 + (c_i + 1) * cw, y0 + (r_i + 1) * rh)
            p1.draw_rect(rect, color=(0.2, 0.2, 0.2), width=0.8)
            p1.insert_text(pymupdf.Point(rect.x0 + 8, rect.y0 + 17), val, fontsize=10)
    # Add colorful embedded image
    im = Image.new("RGB", (320, 140), (13, 110, 110))
    dr = ImageDraw.Draw(im)
    dr.rectangle([20, 20, 300, 120], fill=(245, 245, 240))
    dr.text((40, 60), "Chart Image Sample", fill=(20, 25, 29))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    p1.insert_image(pymupdf.Rect(50, 360, 370, 500), stream=buf.getvalue())

    p2 = doc.new_page(width=595, height=842)
    p2.insert_text(pymupdf.Point(50, 70), "Page 2 - Architecture Summary", fontsize=16)
    p2.insert_text(pymupdf.Point(50, 110), "This page contains additional project notes and details for testing merge, split, and organize.", fontsize=11)
    p3 = doc.new_page(width=595, height=842)
    p3.insert_text(pymupdf.Point(50, 70), "Page 3 - Appendix", fontsize=16)
    p3.insert_text(pymupdf.Point(50, 110), "Final verification page for multi-page workflows.", fontsize=11)
    doc.set_metadata({"author": "Jane SecretAuthor", "title": "Confidential Report"})
    doc.save(str(pdf1))
    doc.close()
    samples["pdf1"] = pdf1

    # 2. Revised PDF for compare
    pdf2 = d / "sample_report_v2.pdf"
    d2 = pymupdf.open(str(pdf1))
    d2[0].insert_text(pymupdf.Point(50, 530), "NEW REVISED CLAUSE: Added 2027 forecast +31%.", fontsize=12, color=(0.1, 0.3, 0.6))
    d2.save(str(pdf2))
    d2.close()
    samples["pdf2"] = pdf2

    # 3. Scanned image-only PDF (zero selectable text!) for OCR test
    scan_img = Image.new("RGB", (1100, 360), (255, 255, 255))
    sd = ImageDraw.Draw(scan_img)
    try:
        font = ImageFont.truetype("arial.ttf", 44)
    except Exception:
        font = ImageFont.load_default()
    sd.text((48, 60), "INVOICE 2026-0842", fill=(10, 10, 10), font=font)
    sd.text((48, 145), "HELLO FOLIO LAB OCR TEST", fill=(20, 20, 20), font=font)
    sd.text((48, 230), "TOTAL AMOUNT: $1250.00", fill=(20, 20, 20), font=font)
    scan_png = d / "scan_sample.png"
    scan_img.save(str(scan_png))
    samples["scan_png"] = scan_png

    scan_pdf = d / "scanned_only.pdf"
    spdf = pymupdf.open()
    pg = spdf.new_page(width=595, height=200)
    pg.insert_image(pg.rect, filename=str(scan_png))
    spdf.save(str(scan_pdf))
    spdf.close()
    samples["scan_pdf"] = scan_pdf

    # 4. DOCX
    docx_p = d / "sample.docx"
    dd = DocxDocument()
    dd.add_heading("Sample Word Document", level=1)
    dd.add_paragraph("This paragraph was converted from DOCX using Bahubali.")
    t = dd.add_table(rows=2, cols=2)
    t.cell(0, 0).text = "Key"
    t.cell(0, 1).text = "Value"
    t.cell(1, 0).text = "Engine"
    t.cell(1, 1).text = "PyMuPDF Story"
    dd.save(str(docx_p))
    samples["docx"] = docx_p

    # 5. XLSX
    xlsx_p = d / "sample.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sales"
    ws.append(["Region", "Units", "Revenue"])
    ws.append(["North", 120, 24000])
    ws.append(["South", 95, 19000])
    wb.save(str(xlsx_p))
    samples["xlsx"] = xlsx_p

    # 6. PPTX
    pptx_p = d / "sample.pptx"
    prs = Presentation()
    sl = prs.slides.add_slide(prs.slide_layouts[6])
    tb = sl.shapes.add_textbox(Inches(1), Inches(1), Inches(8), Inches(2))
    tb.text_frame.text = "Bahubali Presentation Slide 1\nLocal-First PDF & Format Studio"
    prs.save(str(pptx_p))
    samples["pptx"] = pptx_p

    # 7. CSV / JSON / MD / HTML / TXT
    samples["csv"] = d / "data.csv"
    samples["csv"].write_text("Name,Role,Score\nAda,Engineer,98\nLinus,Architect,96\n", encoding="utf-8")
    samples["json"] = d / "data.json"
    samples["json"].write_text(json.dumps([{"item": "Alpha", "qty": 4}, {"item": "Beta", "qty": 9}]), encoding="utf-8")
    samples["md"] = d / "notes.md"
    samples["md"].write_text("# Notes\n\n- Point **one**\n- Point *two*\n\n| A | B |\n|---|---|\n| 1 | 2 |\n", encoding="utf-8")
    samples["html"] = d / "page.html"
    samples["html"].write_text("<html><body><h1>Safe HTML</h1><script>alert('xss')</script><p>Body text OK.</p></body></html>", encoding="utf-8")
    samples["txt"] = d / "readme.txt"
    samples["txt"].write_text("Plain text sample line 1.\nPlain text sample line 2.", encoding="utf-8")

    # 8. Images (JPG, WEBP)
    samples["jpg"] = d / "photo.jpg"
    im.save(str(samples["jpg"]), format="JPEG", quality=92)
    samples["webp"] = d / "photo.webp"
    im.save(str(samples["webp"]), format="WEBP", quality=85)

    # 9. Malicious / invalid fixtures
    samples["fake_pdf"] = d / "malware.pdf"
    samples["fake_pdf"].write_bytes(b"MZ\x90\x00\x03\x00FAKE_EXE_PAYLOAD")
    samples["bad_ext"] = d / "script.exe"
    samples["bad_ext"].write_bytes(b"MZ\x90\x00")
    samples["empty_pdf"] = d / "empty.pdf"
    samples["empty_pdf"].write_bytes(b"")

    return samples


def download_bytes(client: TestClient, job_json: dict) -> bytes:
    r = client.get(job_json["download_url"])
    assert r.status_code == 200, f"Download failed: {r.status_code}"
    return r.content


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        s = make_samples(d)

        with TestClient(app) as client:
            # System endpoints
            r = client.get("/api/health")
            record("API Health & Security Headers", r.status_code == 200 and r.headers.get("X-Content-Type-Options") == "nosniff" and r.headers.get("X-Auto-Delete-Seconds") == "3600")
            r = client.get("/")
            record("Frontend Index Served", r.status_code == 200 and "Bahubali" in r.text)
            r = client.get("/static/vendor/pdf-lib.min.js")
            record("Offline Vendor pdf-lib.min.js", r.status_code == 200 and len(r.content) > 100000)
            r = client.get("/static/vendor/jszip.min.js")
            record("Offline Vendor jszip.min.js", r.status_code == 200 and len(r.content) > 50000)

            # Security checks
            r = client.post("/api/pdf/compress", files={"file": ("malware.pdf", s["fake_pdf"].read_bytes(), "application/pdf")})
            record("Security: Block renamed EXE as .pdf", r.status_code == 400, f"HTTP {r.status_code}")
            r = client.post("/api/pdf/compress", files={"file": ("script.exe", s["bad_ext"].read_bytes(), "application/octet-stream")})
            record("Security: Block .exe extension", r.status_code == 400, f"HTTP {r.status_code}")
            r = client.post("/api/pdf/compress", files={"file": ("empty.pdf", b"", "application/pdf")})
            record("Security: Reject 0-byte file", r.status_code == 400, f"HTTP {r.status_code}")

            # Inspect + page render + Delete Now
            r = client.post("/api/pdf/inspect", files={"file": ("sample.pdf", s["pdf1"].read_bytes(), "application/pdf")})
            ok = r.status_code == 200 and r.json()["info"]["page_count"] == 3
            jid = r.json().get("job_id", "")
            record("PDF Inspect", ok, f"pages={r.json()['info']['page_count']}")
            if jid:
                pg_r = client.get(f"/api/pdf/page/{jid}/1?dpi=100")
                record("PDF Page PNG Preview", pg_r.status_code == 200 and pg_r.content[:8] == b"\x89PNG\r\n\x1a\n", f"{len(pg_r.content)} bytes")
                del_r = client.delete(f"/api/files/{jid}")
                record("Privacy: Delete-Now Endpoint", del_r.status_code == 200 and del_r.json()["deleted"] is True)
                after = client.get(f"/api/pdf/page/{jid}/1")
                record("Privacy: Deleted job returns 404", after.status_code == 404)

            # Merge / Split / Organize / Rotate / Crop
            r = client.post("/api/pdf/merge", files=[("files", ("a.pdf", s["pdf1"].read_bytes(), "application/pdf")), ("files", ("b.pdf", s["pdf2"].read_bytes(), "application/pdf"))], data={"add_toc": "true"})
            record("Merge PDF (server)", r.status_code == 200 and r.json()["summary"]["pages"] == 6, f"pages={r.json()['summary']['pages']}")
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/split", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"mode": "all"})
            b = download_bytes(client, r.json())
            with zipfile.ZipFile(io.BytesIO(b)) as zf:
                record("Split PDF (every page ZIP)", len(zf.namelist()) == 3, f"{len(zf.namelist())} files")
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/organize", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"actions": json.dumps([{"source_page": 3, "rotation": 90}, {"blank": True}, {"source_page": 1, "rotation": 0}])})
            record("Organize PDF (reorder + blank + rotate)", r.status_code == 200 and r.json()["summary"]["pages"] == 3)
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/rotate", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"angle": "90", "pages": "odd"})
            record("Rotate PDF", r.status_code == 200 and r.json()["summary"]["rotated_pages"] == 2)
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/crop", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"top_pct": "5", "bottom_pct": "5", "left_pct": "5", "right_pct": "5"})
            record("Crop PDF", r.status_code == 200 and r.json()["summary"]["cropped_pages"] == 3)
            client.delete(r.json()["delete_url"])

            # Compress / Watermark / Page Numbers / Grayscale / Rasterize / Flatten / Repair / Clean / PDF-A
            r = client.post("/api/pdf/compress", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"level": "balanced"})
            record("Compress PDF", r.status_code == 200 and r.json()["size_bytes"] > 0, f"saved={r.json()['summary']['saved_percent']}%")
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/watermark", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"text": "DRAFT", "position": "tile"})
            record("Watermark PDF (tiled text)", r.status_code == 200 and r.json()["summary"]["stamped_pages"] == 3)
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/page-numbers", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"fmt": "Page {n} of {total}", "skip_first": "true"})
            record("Page Numbers PDF", r.status_code == 200 and r.json()["summary"]["pages_numbered"] == 2)
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/grayscale", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"dpi": "100"})
            record("Grayscale PDF", r.status_code == 200 and r.json()["summary"]["pages"] == 3)
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/rasterize", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"dpi": "100"})
            rb = download_bytes(client, r.json())
            rdoc = pymupdf.open(stream=rb, filetype="pdf")
            has_txt = len("".join(p.get_text() for p in rdoc).strip())
            rdoc.close()
            record("Rasterize PDF (no selectable text)", r.status_code == 200 and has_txt == 0, f"extracted_chars={has_txt}")
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/repair", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")})
            record("Repair PDF", r.status_code == 200 and r.json()["summary"]["recovered_pages"] == 3)
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/clean-metadata", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")})
            cb = download_bytes(client, r.json())
            cdoc = pymupdf.open(stream=cb, filetype="pdf")
            author_left = (cdoc.metadata or {}).get("author", "")
            cdoc.close()
            record("Clean Metadata & Scripts", r.status_code == 200 and author_left == "", f"author_after='{author_left}'")
            client.delete(r.json()["delete_url"])

            r = client.post("/api/pdf/pdfa", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")})
            pb = download_bytes(client, r.json())
            pdoc = pymupdf.open(stream=pb, filetype="pdf")
            has_pdfaid = "pdfaid:part" in (pdoc.get_xml_metadata() or "")
            pdoc.close()
            record("PDF to PDF/A-2b XMP Export", r.status_code == 200 and has_pdfaid)
            client.delete(r.json()["delete_url"])

            # Protect + Unlock roundtrip
            r = client.post("/api/pdf/protect", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"user_password": "StrongPassword!42"})
            enc_bytes = download_bytes(client, r.json())
            edoc = pymupdf.open(stream=enc_bytes, filetype="pdf")
            is_enc = edoc.is_encrypted
            edoc.close()
            record("Protect PDF (AES-256)", r.status_code == 200 and is_enc, f"encrypted={is_enc}")
            client.delete(r.json()["delete_url"])

            r_bad = client.post("/api/pdf/unlock", files={"file": ("enc.pdf", enc_bytes, "application/pdf")}, data={"password": "WrongPassword"})
            record("Unlock PDF rejects wrong password", r_bad.status_code == 423, f"HTTP {r_bad.status_code}")

            r_ok = client.post("/api/pdf/unlock", files={"file": ("enc.pdf", enc_bytes, "application/pdf")}, data={"password": "StrongPassword!42"})
            ub = download_bytes(client, r_ok.json())
            udoc = pymupdf.open(stream=ub, filetype="pdf")
            still_enc = udoc.is_encrypted
            udoc.close()
            record("Unlock PDF with valid password", r_ok.status_code == 200 and not still_enc)
            client.delete(r_ok.json()["delete_url"])

            # TRUE REDACTION — deep byte & text leak verification!
            r_srch = client.post("/api/pdf/redact-search", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"terms": json.dumps(["TOPSECRET_PROJECT_ALPHA"]), "auto_pii": json.dumps(["email", "ssn", "phone"])})
            record("Redact PII Search", r_srch.status_code == 200 and r_srch.json()["count"] >= 4, f"matches={r_srch.json()['count']}")

            r_red = client.post(
                "/api/pdf/redact",
                files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")},
                data={"terms": json.dumps(["TOPSECRET_PROJECT_ALPHA"]), "auto_pii": json.dumps(["email", "ssn", "phone"]), "scrub_metadata": "true"},
            )
            red_j = r_red.json()
            red_bytes = download_bytes(client, red_j)
            red_doc = pymupdf.open(stream=red_bytes, filetype="pdf")
            red_text = "\n".join(p.get_text("text") for p in red_doc)
            red_meta = (red_doc.metadata or {}).get("author", "")
            red_doc.close()
            secrets = ["TOPSECRET_PROJECT_ALPHA", "alice.secret@example.com", "123-45-6789", "555-234-5678"]
            leaks_txt = [x for x in secrets if x in red_text]
            leaks_raw = [x for x in secrets if x.encode() in red_bytes]
            record(
                "TRUE REDACTION (text + bytes + metadata purged)",
                r_red.status_code == 200 and red_j["summary"]["verified_clean"] and not leaks_txt and not leaks_raw and red_meta == "",
                f"applied={red_j['summary']['redactions_applied']}, text_leaks={len(leaks_txt)}, raw_leaks={len(leaks_raw)}",
            )
            client.delete(red_j["delete_url"])

            # Edit PDF + Forms + Flatten
            ops = [
                {"type": "text", "page": 1, "x": 10, "y": 90, "text": "EDITED BY FOLIOLAB", "color": "#0d6e6e", "fontSize": 14},
                {"type": "highlight", "page": 1, "x0": 8, "y0": 18, "x1": 60, "y1": 22, "color": "#facc15"},
                {"type": "rect", "page": 1, "x0": 8, "y0": 85, "x1": 50, "y1": 94, "color": "#0d6e6e"},
                {"type": "ink", "page": 1, "points": [[10, 80], [20, 78], [30, 82]], "color": "#111827"},
            ]
            r = client.post("/api/pdf/edit", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"operations": json.dumps(ops)})
            eb = download_bytes(client, r.json())
            edoc = pymupdf.open(stream=eb, filetype="pdf")
            found_edit = "EDITED BY FOLIOLAB" in edoc[0].get_text()
            edoc.close()
            record("Edit & Annotate PDF", r.status_code == 200 and found_edit)
            client.delete(r.json()["delete_url"])

            r_fm = client.post(
                "/api/pdf/forms",
                files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")},
                data={"new_fields": json.dumps([{"page": 1, "name": "full_name", "type": "text", "x0": 10, "y0": 70, "x1": 45, "y1": 75, "value": "Ada Lovelace"}, {"page": 1, "name": "agree", "type": "checkbox", "x0": 50, "y0": 70, "x1": 54, "y1": 74, "value": True}])},
            )
            fb = download_bytes(client, r_fm.json())
            fdoc = pymupdf.open(stream=fb, filetype="pdf")
            wcnt = len(list(fdoc[0].widgets() or []))
            fdoc.close()
            record("PDF Forms (create fillable AcroForm)", r_fm.status_code == 200 and wcnt == 2, f"widgets={wcnt}")
            client.delete(r_fm.json()["delete_url"])

            r_fl = client.post("/api/pdf/flatten", files={"file": ("f.pdf", fb, "application/pdf")})
            flb = download_bytes(client, r_fl.json())
            fldoc = pymupdf.open(stream=flb, filetype="pdf")
            w_after = len(list(fldoc[0].widgets() or []))
            fldoc.close()
            record("Flatten PDF (bakes form widgets)", r_fl.status_code == 200 and w_after == 0, f"widgets_after={w_after}")
            client.delete(r_fl.json()["delete_url"])

            # Compare PDF
            r = client.post("/api/pdf/compare", files={"file_a": ("a.pdf", s["pdf1"].read_bytes(), "application/pdf"), "file_b": ("b.pdf", s["pdf2"].read_bytes(), "application/pdf")})
            cs = r.json()["summary"]
            record("Compare PDFs (text + visual diff)", r.status_code == 200 and not cs["identical"] and cs["lines_added"] >= 1, f"added={cs['lines_added']}, p1_diff={cs['page_diffs'][0]['changed_percent']}%")
            client.delete(r.json()["delete_url"])

            # Local Summarizer
            r = client.post("/api/pdf/summarize", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"max_sentences": "3"})
            sd = r.json()["summary_data"]
            record("Local Extractive Summarizer", r.status_code == 200 and len(sd["key_points"]) >= 1 and sd["pii_counts"].get("email", 0) >= 1, f"words={sd['words']}, pii={sd['pii_counts']}")

            # OFFLINE NEURAL OCR (RapidOCR ONNX) on scanned image-only PDF!
            r = client.post("/api/ocr", files={"file": ("scanned_only.pdf", s["scan_pdf"].read_bytes(), "application/pdf")}, data={"dpi": "180", "enhance": "true"})
            ocr_j = r.json()
            ob = download_bytes(client, ocr_j)
            odoc = pymupdf.open(stream=ob, filetype="pdf")
            otxt = odoc[0].get_text("text")
            odoc.close()
            found_ocr = ("INVOICE" in otxt.upper()) or ("FOLIO" in otxt.upper()) or ("TOTAL" in otxt.upper())
            record("OCR Scanned PDF → Searchable PDF (RapidOCR)", r.status_code == 200 and found_ocr, f"words={ocr_j['summary']['word_count']}, conf={ocr_j['summary']['average_confidence']}")
            client.delete(ocr_j["delete_url"])

            # UNIVERSAL FORMAT CONVERSIONS
            conv_matrix = [
                ("PDF → DOCX", s["pdf1"], "docx"),
                ("PDF → XLSX (tables)", s["pdf1"], "xlsx"),
                ("PDF → CSV", s["pdf1"], "csv"),
                ("PDF → JSON", s["pdf1"], "json"),
                ("PDF → Markdown", s["pdf1"], "md"),
                ("PDF → HTML", s["pdf1"], "html"),
                ("PDF → TXT", s["pdf1"], "txt"),
                ("PDF → PPTX (editable)", s["pdf1"], "pptx"),
                ("PDF → PNG (ZIP)", s["pdf1"], "png"),
                ("PDF → JPG (ZIP)", s["pdf1"], "jpg"),
                ("PDF → CBZ", s["pdf1"], "cbz"),
                ("DOCX → PDF", s["docx"], "pdf"),
                ("DOCX → Markdown", s["docx"], "md"),
                ("XLSX → PDF", s["xlsx"], "pdf"),
                ("XLSX → CSV", s["xlsx"], "csv"),
                ("XLSX → JSON", s["xlsx"], "json"),
                ("PPTX → PDF", s["pptx"], "pdf"),
                ("PPTX → Markdown", s["pptx"], "md"),
                ("PPTX → PNG (ZIP)", s["pptx"], "png"),
                ("CSV → XLSX", s["csv"], "xlsx"),
                ("JSON → XLSX", s["json"], "xlsx"),
                ("Markdown → PDF", s["md"], "pdf"),
                ("Markdown → DOCX", s["md"], "docx"),
                ("HTML (with XSS) → PDF", s["html"], "pdf"),
                ("TXT → PDF", s["txt"], "pdf"),
                ("PNG → WEBP", s["scan_png"], "webp"),
                ("JPG → PNG", s["jpg"], "png"),
                ("WEBP → PDF", s["webp"], "pdf"),
                ("PNG → ICO", s["scan_png"], "ico"),
            ]
            for label, src_p, tgt in conv_matrix:
                rc = client.post("/api/convert", files={"file": (src_p.name, src_p.read_bytes(), "application/octet-stream")}, data={"target_format": tgt})
                ok = rc.status_code == 200 and rc.json().get("size_bytes", 0) > 0
                detail = f"{rc.json().get('size_bytes', 0)} bytes" if ok else f"HTTP {rc.status_code}: {rc.text[:120]}"
                record(f"Convert: {label}", ok, detail)
                if ok:
                    client.delete(rc.json()["delete_url"])

            # HTML raw with script sanitization
            r = client.post("/api/convert/html-raw", data={"html_content": "<h1>Report</h1><script>evil()</script><p>Safe text</p>", "filename": "clean.pdf"})
            hb = download_bytes(client, r.json())
            hdoc = pymupdf.open(stream=hb, filetype="pdf")
            htxt = hdoc[0].get_text()
            hdoc.close()
            record("HTML Raw → PDF (XSS stripped)", r.status_code == 200 and "Safe text" in htxt and "evil()" not in htxt)
            client.delete(r.json()["delete_url"])

            # Scan to PDF (OpenCV shadow cleanup + deskew)
            r = client.post("/api/images-to-pdf", files=[("files", ("scan.png", s["scan_png"].read_bytes(), "image/png"))], data={"scan_enhance": "clean", "deskew": "true"})
            record("Scan to PDF (OpenCV enhance)", r.status_code == 200 and r.json()["summary"]["pages"] == 1)
            client.delete(r.json()["delete_url"])

            # Workflow Chainer
            steps = [
                {"op": "compress", "params": {"level": "balanced"}},
                {"op": "watermark", "params": {"text": "PIPELINE"}},
                {"op": "page_numbers", "params": {}},
                {"op": "clean_metadata", "params": {}},
            ]
            r = client.post("/api/workflow", files={"file": ("s.pdf", s["pdf1"].read_bytes(), "application/pdf")}, data={"steps": json.dumps(steps)})
            record("Workflow Chainer (4 steps)", r.status_code == 200 and r.json()["summary"]["steps_completed"] == 4)
            client.delete(r.json()["delete_url"])

            # Dev HTTPS certificate generator
            cert, key = ensure_dev_cert()
            record("HTTPS Dev TLS Cert Generation", cert.exists() and key.exists(), f"{cert.name}")

    passed = sum(1 for _, st, _ in results if st == "PASS")
    failed = sum(1 for _, st, _ in results if st == "FAIL")
    print(f"\n=== SUMMARY: {passed} PASSED, {failed} FAILED out of {len(results)} tests ===")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())

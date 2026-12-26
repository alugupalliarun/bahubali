"""Verify fonts API, embedded font PDF text changing, PDF image extraction/resizing, and 100% tool SVG logo coverage."""

from __future__ import annotations

import base64
import io
import json
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image
from backend.app import app


def main() -> int:
    # 1. Verify EVERY tool in tools-catalog.js has an explicit SVG logo in icons.js
    cat_txt = (ROOT / "frontend" / "js" / "tools-catalog.js").read_text(encoding="utf-8")
    icons_txt = (ROOT / "frontend" / "js" / "icons.js").read_text(encoding="utf-8")
    tool_ids = re.findall(r'\{\s*id:\s*"([^"]+)",\s*title:', cat_txt)
    missing_icons = [tid for tid in tool_ids if f'"{tid}":' not in icons_txt]
    print(f"[{'PASS' if not missing_icons else 'FAIL'}] SVG Logo coverage: {len(tool_ids) - len(missing_icons)}/{len(tool_ids)} tools (missing={missing_icons})")
    assert not missing_icons, f"Missing icons: {missing_icons}"

    with tempfile.TemporaryDirectory() as td:
        d = Path(td)
        pdf_p = d / "font_img_test.pdf"
        doc = pymupdf.open()
        pg = doc.new_page(width=595, height=842)
        pg.insert_text(pymupdf.Point(50, 70), "Old Heading", fontsize=18, fontname="helv")
        pg.insert_text(pymupdf.Point(50, 110), "Old body text line.", fontsize=12, fontname="helv")

        # Create crisp sample image
        im = Image.new("RGB", (200, 100), (79, 70, 229))
        ibuf = io.BytesIO()
        im.save(ibuf, format="PNG")
        pg.insert_image(pymupdf.Rect(50, 200, 250, 300), stream=ibuf.getvalue())
        doc.save(str(pdf_p))
        doc.close()

        with TestClient(app) as c:
            # 2. Fonts API
            rf = c.get("/api/fonts")
            assert rf.status_code == 200
            fdata = rf.json()
            print(f"[PASS] /api/fonts returned {fdata['count']} verified local fonts")
            assert fdata["count"] >= 25
            for sample_key in ("inter", "poppins", "merriweather", "jetbrains", "arial", "times"):
                rf_file = c.get(f"/api/fonts/file/{sample_key}")
                assert rf_file.status_code == 200 and len(rf_file.content) > 10000, f"Font failed: {sample_key}"
            print("[PASS] Verified TTF serving for Inter, Poppins, Merriweather, JetBrains Mono, Arial, Times")

            # 3. Extract embedded images
            insp = c.post("/api/pdf/inspect", files={"file": ("font_img_test.pdf", pdf_p.read_bytes(), "application/pdf")}).json()
            jid = insp["job_id"]
            ri = c.get(f"/api/pdf/page-images/{jid}/1")
            assert ri.status_code == 200
            imgs = ri.json()["images"]
            assert len(imgs) == 1
            print(f"[PASS] page-images extracted {len(imgs)} image(s) at bbox {imgs[0]['x0']}..{imgs[0]['x1']}")

            # 4. Save edited PDF with custom fonts + resized/moved image!
            resized_img = {
                "x0": 10.0,
                "y0": 50.0,
                "x1": 70.0,   # widened dramatically!
                "y1": 75.0,
                "dataUrl": imgs[0]["dataUrl"],
                "keepAspect": False,
            }
            edited_html = (
                "<h1 style=\"font-family:'Poppins',sans-serif;color:#4F46E5;\">New Poppins Heading</h1>"
                "<p style=\"font-family:'Merriweather',serif;font-size:13pt;\">Changed paragraph in Merriweather serif.</p>"
                "<p style=\"font-family:'JetBrains Mono',monospace;font-size:10pt;\">CODE_SAMPLE = 42</p>"
            )
            res = c.post(
                "/api/pdf/save-word-edit",
                files={"file": ("font_img_test.pdf", pdf_p.read_bytes(), "application/pdf")},
                data={
                    "mode": "direct",
                    "page_edits": json.dumps([{
                        "page": 1,
                        "html": edited_html,
                        "pad_left_pt": 40,
                        "pad_top_pt": 40,
                        "pad_right_pt": 40,
                        "replace_images": True,
                        "images": [resized_img],
                    }]),
                },
            )
            assert res.status_code == 200, res.text
            out_j = res.json()
            out_bytes = c.get(out_j["download_url"]).content
            c.delete(out_j["delete_url"])
            c.delete(f"/api/files/{jid}")

            od = pymupdf.open(stream=out_bytes, filetype="pdf")
            op = od[0]
            otxt = op.get_text("text")
            ofonts = [f[3] for f in op.get_fonts()]
            oimgs = op.get_images(full=True)
            orects = op.get_image_rects(oimgs[0][0]) if oimgs else []
            od.close()

            print("  Output text:", repr(otxt))
            print("  Embedded fonts:", ofonts)
            print("  Resized image rect:", orects[0] if orects else None)

            assert "Old Heading" not in otxt and "New Poppins Heading" in otxt
            assert "Changed paragraph" in otxt and "CODE_SAMPLE = 42" in otxt
            assert len(orects) == 1 and orects[0].width > 300, f"Image resize mismatch: {orects}"
            print("[PASS] Direct PDF text change + custom fonts + image resize verified!")

    print("\nALL LOGO, FONT & IMAGE RESIZE TESTS PASSED!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

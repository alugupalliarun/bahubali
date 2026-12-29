"""Multi-step PDF & Format Conversion Workflow Chainer for Bahubali."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from backend import convert_engine, pdf_engine, pdf_extras

WORKFLOW_OUTPUT_FORMATS: dict[str, tuple[str, str]] = {
    "pdf": (".pdf", "pdf"),
    "docx": (".docx", "docx"),
    "xlsx": (".xlsx", "xlsx"),
    "pptx": (".pptx", "pptx"),
    "md": (".md", "md"),
    "html": (".html", "html"),
    "txt": (".txt", "txt"),
    "csv": (".csv", "csv"),
    "json": (".json", "json"),
    "png": (".zip", "png"),
    "jpg": (".zip", "jpg"),
    "webp": (".zip", "webp"),
    "tiff": (".zip", "tiff"),
    "cbz": (".cbz", "cbz"),
    "epub": (".epub", "epub"),
    "pdfa": (".pdf", "pdfa"),
}


def run_workflow(
    src_pdf: Path,
    work_dir: Path,
    steps: list[dict[str, Any]],
    password: str | None = None,
    output_format: str = "pdf",
) -> tuple[Path, list[dict[str, Any]]]:
    """Execute a sequence of real PDF transformations, optionally converting the final PDF to another format."""
    out_fmt = (output_format or "pdf").strip().lower().lstrip(".")
    if out_fmt not in WORKFLOW_OUTPUT_FORMATS:
        raise ValueError(f"Unsupported final conversion format '{output_format}'.")
    if not steps and out_fmt == "pdf":
        raise ValueError("Workflow must include at least one step or a final conversion format.")
    if len(steps) > 10:
        raise ValueError("Workflows are limited to 10 steps per run.")

    current = src_pdf
    report: list[dict[str, Any]] = []
    cur_pw = password
    encrypted_output = False

    for idx, step in enumerate(steps, 1):
        op = str(step.get("op", "")).strip().lower()
        params = step.get("params") or {}
        nxt = work_dir / f"wf_step_{idx}.pdf"

        if op == "rotate":
            res = pdf_engine.rotate_pdf(current, nxt, angle=int(params.get("angle", 90)), page_spec=str(params.get("pages", "all")), password=cur_pw)
        elif op == "compress":
            res = pdf_engine.compress_pdf(current, nxt, level=str(params.get("level", "balanced")), password=cur_pw)
        elif op == "watermark":
            res = pdf_engine.watermark_pdf(
                current, nxt,
                text=str(params.get("text", "CONFIDENTIAL")),
                opacity=float(params.get("opacity", 0.25)),
                font_size=float(params.get("font_size", 42)),
                color=str(params.get("color", "#D94F3D")),
                angle=int(params.get("angle", 45)),
                position=str(params.get("position", "center")),
                password=cur_pw,
            )
        elif op == "page_numbers":
            res = pdf_engine.add_page_numbers(
                current, nxt,
                position=str(params.get("position", "bottom-center")),
                fmt=str(params.get("fmt", "{n} / {total}")),
                font_size=float(params.get("font_size", 10)),
                password=cur_pw,
            )
        elif op == "flatten":
            res = pdf_engine.flatten_pdf(current, nxt, password=cur_pw)
        elif op == "grayscale":
            res = pdf_engine.grayscale_pdf(current, nxt, dpi=int(params.get("dpi", 150)), password=cur_pw)
        elif op == "clean_metadata":
            res = pdf_engine.scrub_metadata_pdf(current, nxt, remove_metadata=True, remove_embedded_files=True, remove_javascript=True, password=cur_pw)
        elif op == "crop":
            res = pdf_engine.crop_pdf(
                current, nxt,
                top_pct=float(params.get("top_pct", 5)),
                right_pct=float(params.get("right_pct", 5)),
                bottom_pct=float(params.get("bottom_pct", 5)),
                left_pct=float(params.get("left_pct", 5)),
                password=cur_pw,
            )
        elif op == "rasterize":
            res = pdf_engine.rasterize_pdf(current, nxt, dpi=int(params.get("dpi", 150)), password=cur_pw)
        elif op == "pdfa":
            res = pdf_engine.convert_to_pdfa(current, nxt, password=cur_pw)
        elif op == "protect":
            pw = str(params.get("password", ""))
            res = pdf_engine.protect_pdf(current, nxt, user_password=pw)
            cur_pw = pw
            encrypted_output = True
        else:
            raise ValueError(f"Unknown workflow step '{op}'.")

        report.append({"step": idx, "op": op, "result": res})
        current = nxt

    # Optional final step: convert the processed PDF into another format
    if out_fmt != "pdf":
        if encrypted_output and out_fmt != "pdfa":
            raise ValueError(
                f"Cannot convert a password-protected PDF to .{out_fmt}. Remove the Protect step or keep final output as PDF."
            )
        ext, target = WORKFLOW_OUTPUT_FORMATS[out_fmt]
        converted_path = work_dir / f"wf_final_{out_fmt}{ext}"
        if out_fmt == "epub":
            conv_res = pdf_extras.pdf_to_epub(current, converted_path)
        elif out_fmt == "pdfa":
            conv_res = pdf_engine.convert_to_pdfa(current, converted_path, password=cur_pw)
        else:
            conv_res = convert_engine.universal_convert(current, converted_path, target)
        report.append({"step": len(report) + 1, "op": f"convert_to_{out_fmt}", "result": conv_res})
        current = converted_path

    return current, report

"""Multi-step Workflow Chainer (inspired by Filee routes + iLovePDF Workflows)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from backend import pdf_engine


def run_workflow(src_pdf: Path, work_dir: Path, steps: list[dict[str, Any]], password: str | None = None) -> tuple[Path, list[dict[str, Any]]]:
    """Execute a sequence of real PDF transformations, piping each step's output into the next."""
    if not steps:
        raise ValueError("Workflow must include at least one step.")
    if len(steps) > 10:
        raise ValueError("Workflows are limited to 10 steps per run.")

    current = src_pdf
    report: list[dict[str, Any]] = []
    cur_pw = password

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
        else:
            raise ValueError(f"Unknown workflow step '{op}'.")

        report.append({"step": idx, "op": op, "result": res})
        current = nxt

    return current, report

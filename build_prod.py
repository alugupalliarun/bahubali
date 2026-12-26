"""Production build & integrity check for Bahubali.
Compiles all Python modules, syntax-checks all JS files, packages a clean dist/ artifact
with SHA-256 manifest, and prints a build report."""

from __future__ import annotations

import hashlib
import json
import py_compile
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def minify_css(css: str) -> str:
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)
    css = re.sub(r"\s+", " ", css)
    css = re.sub(r"\s*([{}:;,>+~])\s*", r"\1", css)
    return css.replace(";}", "}").strip()


def main() -> int:
    print("1) Compiling Python backend...")
    py_files = sorted((ROOT / "backend").glob("*.py")) + [ROOT / "start.py"]
    for pf in py_files:
        py_compile.compile(str(pf), doraise=True)
    print(f"   OK ({len(py_files)} Python files compiled cleanly)")

    print("2) Checking frontend JavaScript syntax...")
    js_files = sorted((ROOT / "frontend" / "js").glob("*.js"))
    for jf in js_files:
        subprocess.run(["node", "--check", str(jf)], check=True)
    print(f"   OK ({len(js_files)} JS modules verified)")

    print("3) Building clean dist/ production artifact...")
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)

    # Copy backend source (no __pycache__)
    shutil.copytree(ROOT / "backend", DIST / "backend", ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    # Copy frontend source + optimize CSS
    shutil.copytree(ROOT / "frontend", DIST / "frontend", ignore=shutil.ignore_patterns("*.map"))
    css_path = DIST / "frontend" / "styles.css"
    orig_css = css_path.read_text(encoding="utf-8")
    min_css = minify_css(orig_css)
    css_path.write_text(min_css, encoding="utf-8")
    print(f"   styles.css minified: {len(orig_css)} -> {len(min_css)} bytes")

    for name in ("start.py", "requirements.txt", "README.md"):
        if (ROOT / name).exists():
            shutil.copy2(ROOT / name, DIST / name)

    # Generate SHA-256 manifest
    manifest = {}
    total_bytes = 0
    for f in sorted(DIST.rglob("*")):
        if f.is_file():
            rel = f.relative_to(DIST).as_posix()
            sz = f.stat().st_size
            total_bytes += sz
            manifest[rel] = {"bytes": sz, "sha256": sha256_file(f)}

    (DIST / "manifest.json").write_text(json.dumps({"files": len(manifest), "total_bytes": total_bytes, "entries": manifest}, indent=2), encoding="utf-8")
    print(f"   OK: dist/ built ({len(manifest)} files, {total_bytes / 1024:.1f} KB total)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

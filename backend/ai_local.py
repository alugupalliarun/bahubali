"""Honest local document intelligence: extractive summarizer, keyword extractor, stats & PII scanner.
Runs 100% locally in Python with zero cloud API calls."""

from __future__ import annotations

import math
import re
from collections import Counter
from pathlib import Path
from typing import Any

import pymupdf

from backend.ocr_engine import find_pii_matches

_STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "from", "your", "have", "are",
    "was", "were", "will", "would", "could", "should", "about", "there", "their",
    "which", "when", "where", "what", "while", "into", "than", "then", "them",
    "they", "been", "being", "also", "more", "some", "such", "only", "other",
    "over", "very", "just", "like", "most", "both", "each", "many", "much",
    "here", "does", "done", "after", "before", "between", "under", "again",
    "these", "those", "because", "through", "during", "without", "within",
    "cannot", "shall", "must", "may", "might", "not", "but", "all", "any",
    "can", "had", "has", "its", "our", "out", "who", "how", "why", "you",
    "his", "her", "him", "she", "did", "get", "got", "one", "two", "use",
}

_SENT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])")
_WORD_RE = re.compile(r"[A-Za-z][A-Za-z0-9'-]{2,}")


def extract_pdf_text(pdf_path: Path, max_pages: int = 120) -> tuple[str, int, list[str]]:
    from backend.pdf_engine import open_pdf_safe

    doc = open_pdf_safe(pdf_path)
    try:
        pages = min(len(doc), max_pages)
        per_page = [doc[i].get_text("text").strip() for i in range(pages)]
        total_pages = len(doc)
    finally:
        doc.close()
    return "\n\n".join(p for p in per_page if p), total_pages, per_page


def summarize_pdf(pdf_path: Path, max_sentences: int = 6) -> dict[str, Any]:
    text, total_pages, per_page = extract_pdf_text(pdf_path)
    if not text.strip():
        return {
            "mode": "Local Extractive (no cloud AI)",
            "pages": total_pages,
            "words": 0,
            "reading_minutes": 0,
            "summary": "",
            "key_points": [],
            "top_keywords": [],
            "warning": "No selectable text found. Run OCR PDF first for scanned documents.",
            "pii_counts": {},
        }

    clean = re.sub(r"[ \t]+", " ", text)
    clean = re.sub(r"\n{2,}", ". ", clean)
    clean = re.sub(r"\n", " ", clean)
    clean = re.sub(r"\.\s*\.", ".", clean)

    raw_sents = [s.strip() for s in _SENT_RE.split(clean) if 35 <= len(s.strip()) <= 420]
    if not raw_sents:
        raw_sents = [s.strip() for s in re.split(r"[.\n]+", text) if len(s.strip()) > 20]

    words = [w.lower() for w in _WORD_RE.findall(text)]
    filtered = [w for w in words if w not in _STOPWORDS]
    freq = Counter(filtered)
    max_freq = max(freq.values()) if freq else 1
    norm_freq = {w: c / max_freq for w, c in freq.items()}

    scored: list[tuple[float, int, str]] = []
    seen_norm: set[str] = set()
    for idx, sent in enumerate(raw_sents):
        key = re.sub(r"\W+", "", sent.lower())[:60]
        if key in seen_norm:
            continue
        seen_norm.add(key)
        toks = [w.lower() for w in _WORD_RE.findall(sent) if w.lower() not in _STOPWORDS]
        if len(toks) < 3:
            continue
        score = sum(norm_freq.get(t, 0.0) for t in toks) / math.sqrt(len(toks))
        # Mild lead bias for document openings
        if idx < 3:
            score *= 1.18
        scored.append((score, idx, sent))

    top_n = max(1, min(max_sentences, len(scored)))
    picked = sorted(sorted(scored, key=lambda x: x[0], reverse=True)[:top_n], key=lambda x: x[1])
    key_points = [s for _, _, s in picked]
    summary = " ".join(key_points)

    pii = find_pii_matches(text)
    pii_counts = dict(Counter(h["category"] for h in pii))

    return {
        "mode": "Local Extractive TF-Frequency (100% offline, no cloud AI)",
        "pages": total_pages,
        "words": len(words),
        "characters": len(text),
        "reading_minutes": max(1, round(len(words) / 220)) if words else 0,
        "summary": summary,
        "key_points": key_points,
        "top_keywords": [{"word": w, "count": c} for w, c in freq.most_common(12)],
        "pii_counts": pii_counts,
        "warning": None,
    }

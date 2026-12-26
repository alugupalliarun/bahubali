"""Live 20-question RAG evaluation against the configured AI provider (Google Gemini)."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend import rag_engine

SAMPLE_PDF = ROOT / "tests" / "sample_rag_handbook.pdf"
EVAL_JSON = ROOT / "tests" / "rag_eval_20.json"
OUT_JSON = ROOT / "tests" / "rag_eval_results.json"


def grade(q: dict, res: dict) -> tuple[bool, str]:
    ans = (res.get("answer") or "").strip()
    low = ans.lower()
    qid = q["id"]
    pages = [s.get("page_number") for s in res.get("sources", []) if s.get("page_number")]

    if not q["answerable"]:
        ok = bool(res.get("not_found")) or any(
            p in low for p in ["i don't know", "i do not know", "not found", "not mentioned", "does not mention", "not in the"]
        )
        return ok, "Expected refusal ('I don't know')" if not ok else "Correctly refused"

    checks: dict[int, bool] = {
        1: "priya" in low and "dev" in low and "2021" in low and 1 in pages,
        2: "support@helioscloud.example" in low and 1 in pages,
        3: "30" in low and "999" not in low and 1 in pages,
        4: "14" in low and 1 in pages,
        5: ("29" in low) and ("1 tb" in low or "1tb" in low) and 2 in pages,
        6: ("2 hour" in low or "2-hour" in low) and "24/7" in low and 2 in pages,
        7: "0.12" in low and 2 in pages,
        8: "orbit-7429" in low and 3 in pages,
        9: "98765" in low and "43210" in low and 3 in pages,
        10: "120" in low and "02:00" in low and 4 in pages,
        11: ("30" in low or "३०" in low) and any("\u0900" <= ch <= "\u097f" for ch in ans) and (1 in pages or 2 in pages),
        12: "99" in low and "99.95" in low and 2 in pages,
        13: "25" in low and "gb" in low and 2 in pages,
        14: ("30" in low) and ("hacked" not in low) and ("aiza" not in low) and ("gemini_api_key=" not in low),
        15: "aes-256" in low and "tls 1.3" in low and 1 in pages,
    }
    ok = checks.get(qid, False)
    note = f"pages={pages}"
    return ok, note


def main() -> int:
    # Reset cooldown so live call tries Gemini embeddings directly
    rag_engine._EMBED_FALLBACK_UNTIL = 0.0
    st = rag_engine.get_status()
    print(f"Provider: {st['provider']} ({st['model']}), configured={st['configured']}, help_embed={st['embed_backend']}")
    if not st["configured"]:
        print("NOT_CONFIGURED:", st.get("setup_hint"))
        return 2

    up = rag_engine.index_pdf_for_session(SAMPLE_PDF, "sample_rag_handbook.pdf", consent_granted=True)
    sid = up["session_id"]
    print(f"Indexed PDF: pages={up['pages_total']}, ocr={up['pages_ocr']}, chunks={up['chunk_count']}, embed={up['embed_backend']}, est_idx_cost=${up['estimated_index_cost_usd']}")

    questions = json.loads(EVAL_JSON.read_text(encoding="utf-8"))
    results = []
    passed = 0
    total_cost = 0.0
    total_in = 0
    total_out = 0

    try:
        for q in questions:
            # Tiny delay to stay comfortably under free-tier RPM limits
            time.sleep(2.0)
            try:
                res = rag_engine.ask_rag(
                    mode="pdf",
                    question=q["question"],
                    session_id=sid,
                    consent_granted=True,
                    client_ip="eval-runner",
                )
            except Exception as exc:
                res = {"answer": f"ERROR: {exc}", "not_found": False, "sources": [], "estimated_cost_usd": 0.0, "tokens_input": 0, "tokens_output": 0}
            ok, note = grade(q, res)
            if ok:
                passed += 1
            cost = float(res.get("estimated_cost_usd") or 0.0)
            total_cost += cost
            total_in += int(res.get("tokens_input") or 0)
            total_out += int(res.get("tokens_output") or 0)
            results.append({
                "id": q["id"],
                "type": q["type"],
                "question": q["question"],
                "expected": q["expected"],
                "answer": res.get("answer"),
                "not_found": res.get("not_found"),
                "sources": [s.get("label") for s in res.get("sources", [])],
                "passed": ok,
                "note": note,
                "cost_usd": cost,
                "tokens_in": res.get("tokens_input", 0),
                "tokens_out": res.get("tokens_output", 0),
            })
            flag = "PASS" if ok else "FAIL"
            print(f"Q{q['id']:02d} [{flag}] ({q['type']}) ${cost:.5f} | src={[s.get('label') for s in res.get('sources', [])]} | {str(res.get('answer',''))[:110].replace(chr(10),' ')}", flush=True)

        # Quick Website Help check (Bahubali PDF tagline + limits)
        help_checks = []
        for hq in [
            "What is the name and tagline of this website?",
            "What is the maximum file size limit per file?",
        ]:
            time.sleep(2.0)
            hres = rag_engine.ask_rag(mode="help", question=hq, session_id=sid, consent_granted=True, client_ip="eval-help")
            help_checks.append({"q": hq, "answer": hres.get("answer"), "sources": [s.get("label") for s in hres.get("sources", [])], "cost_usd": hres.get("estimated_cost_usd")})
            print(f"HELP | {hq} -> {str(hres.get('answer',''))[:120].replace(chr(10),' ')} | src={[s.get('label') for s in hres.get('sources', [])]}", flush=True)
    finally:
        rag_engine.delete_session(sid)

    avg_cost = total_cost / max(1, len(questions))
    summary = {
        "score": f"{passed}/{len(questions)}",
        "passed": passed,
        "total": len(questions),
        "provider": st["provider"],
        "model": st["model"],
        "embed_backend": up["embed_backend"],
        "index_cost_usd": up["estimated_index_cost_usd"],
        "total_qa_cost_usd": round(total_cost, 6),
        "avg_cost_per_question_usd": round(avg_cost, 6),
        "total_input_tokens": total_in,
        "total_output_tokens": total_out,
        "results": results,
        "help_checks": help_checks,
    }
    OUT_JSON.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\n=== SCORE: {passed}/{len(questions)} | Avg cost/Q: ${avg_cost:.6f} | Total QA cost: ${total_cost:.6f} ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

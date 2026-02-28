"""
Scorer — evaluates full transcript and generates structured report.
Uses scorer_system prompt; returns JSON scorecard.
"""

import json
from typing import Optional

import anthropic

from app.config import settings
from app.prompts.scorer_system import SCORER_SYSTEM_PROMPT

client = anthropic.Anthropic(api_key=settings.anthropic_api_key)


def _format_time(seconds: int) -> str:
    m, s = divmod(seconds, 60)
    return f"{m}:{s:02d}"


def _format_code_evolution(snapshots: list[dict]) -> str:
    if not snapshots:
        return "No code snapshots recorded."
    significant = [s for s in snapshots if s.get("event") in ("init", "run", "submit", "result")]
    if not significant:
        significant = [snapshots[0], snapshots[-1]] if len(snapshots) > 1 else snapshots
    lines = []
    for s in significant[:10]:
        lines.append(
            f"[{_format_time(s.get('timestamp', 0))}] Event: {s.get('event', 'unknown')}\n"
            f"```{s.get('language', '')}\n{s.get('code', '')[:500]}\n```"
        )
    return "\n\n".join(lines)


def _fallback_report() -> dict:
    return {
        "overall_score": 0,
        "dimensions": {
            "problem_understanding": {"score": 0, "evidence": "Scoring failed"},
            "approach_strategy": {"score": 0, "evidence": "Scoring failed"},
            "communication": {"score": 0, "evidence": "Scoring failed"},
            "code_quality": {"score": 0, "evidence": "Scoring failed"},
            "technical_depth": {"score": 0, "evidence": "Scoring failed"},
            "composure": {"score": 0, "evidence": "Scoring failed"},
        },
        "strengths": [],
        "areas_to_improve": ["Unable to generate report — please try again"],
        "specific_tips": [],
        "ai_readiness": {
            "ai_allowed_interviews": "needs_work",
            "no_ai_interviews": "needs_work",
            "reasoning": "Report generation failed",
        },
        "next_practice_recommendation": "Try the interview again",
    }


async def score_interview(
    problem_context: dict,
    transcript: list[dict],
    code_snapshots: list[dict],
    test_results: list[dict],
    question_bank: dict,
) -> dict:
    transcript_text = "\n".join(
        f"[{_format_time(t['timestamp'])}] {'CANDIDATE' if t['role'] == 'user' else 'INTERVIEWER'}: {t['content']}"
        for t in transcript
    )

    code_evolution = _format_code_evolution(code_snapshots)

    test_results_text = "\n".join(
        f"[{_format_time(t.get('timestamp', 0))}] {'✓ Passed' if t.get('passed') else '✗ Failed'}: "
        f"Output={t.get('output', 'N/A')}, Expected={t.get('expected', 'N/A')}"
        for t in test_results
    ) or "No test runs recorded."

    problem_json = json.dumps({
        "title": problem_context.get("title", "Unknown"),
        "difficulty": problem_context.get("difficulty", "Unknown"),
        "topics": problem_context.get("topics", []),
        "description": (problem_context.get("description") or "")[:1000],
    }, indent=2)

    prompt = SCORER_SYSTEM_PROMPT.format(
        transcript=transcript_text,
        problem_json=problem_json,
    )

    response = client.messages.create(
        model=settings.anthropic_model,
        max_tokens=2000,
        messages=[{"role": "user", "content": prompt}],
    )

    response_text = response.content[0].text.strip()
    if response_text.startswith("```"):
        response_text = response_text.split("\n", 1)[1]
        if response_text.endswith("```"):
            response_text = response_text[:-3]
        response_text = response_text.strip()

    try:
        return json.loads(response_text)
    except json.JSONDecodeError:
        return _fallback_report()

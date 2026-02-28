"""
Question Generator — generates problem-specific interview question banks using Claude.
Cache in Supabase; get_or_generate_questions checks cache first.
"""

import json
from typing import Optional

import anthropic

from app.config import settings
from app.services.problem_enricher import enrich_problem, strip_html

client = anthropic.Anthropic(api_key=settings.anthropic_api_key)

QUESTION_GENERATION_PROMPT = """
You are an expert technical interviewer preparing a question bank for a specific coding problem.

## PROBLEM DETAILS
Title: {title}
Difficulty: {difficulty}
Topics: {topics}
Description:
{description}

Constraints:
{constraints}

## KNOWN APPROACHES (from LeetCode community — top voted solutions)
{top_discussions_summary}

## OFFICIAL SOLUTION
{official_solution_summary}

## HINTS (from LeetCode)
{hints}

## SIMILAR PROBLEMS
{similar_questions}

## YOUR TASK
Generate a bank of interview questions SPECIFIC TO THIS EXACT PROBLEM.
Every question must be directly relevant — no generic questions.

Think about:
1. What wrong approaches do candidates commonly try first for THIS problem?
2. What are the specific edge cases given THIS problem's constraints?
3. What are the known optimal approaches and their tradeoffs?
4. What follow-up variations would interviewers ask?
5. What deeper CS concepts does this problem connect to?

## OUTPUT FORMAT (respond with ONLY valid JSON, no markdown fences, no other text)

{{
  "before_coding": [
    {{ "question": "...", "purpose": "...", "good_answer_signals": ["..."], "when_to_ask": "always" }}
  ],
  "during_coding": [
    {{ "question": "...", "purpose": "...", "trigger": "...", "good_answer_signals": ["..."] }}
  ],
  "after_solution": [
    {{ "question": "...", "purpose": "...", "expected_answer_range": "...", "good_answer_signals": ["..."] }}
  ],
  "optimization_probes": [
    {{ "question": "...", "applies_when": "...", "optimal_direction": "..." }}
  ],
  "edge_case_probes": [
    {{ "case": "...", "question": "...", "why_tricky": "..." }}
  ],
  "follow_up_variations": [
    {{ "variation": "...", "how_it_changes_approach": "...", "difficulty_delta": "harder" }}
  ],
  "common_mistakes": [
    {{ "mistake": "...", "detection_signal": "...", "question_to_ask": "...", "teaching_moment": "..." }}
  ]
}}

Generate at least 3 items per category.
"""


async def get_or_generate_questions(title_slug: str) -> dict:
    cached = await _check_cache(title_slug)
    if cached:
        await _increment_usage(title_slug)
        return cached

    enriched = await enrich_problem(title_slug)
    if "error" in enriched:
        return _generate_minimal_bank(title_slug)

    question_bank = await _generate_question_bank(enriched)
    await _save_to_cache(title_slug, enriched, question_bank)

    return question_bank


async def _generate_question_bank(enriched: dict) -> dict:
    problem = enriched["problem"]

    discussions_summary = "\n".join(
        f"- [{d['votes']} votes] {d['title']}: {d['content'][:200]}"
        for d in enriched.get("top_discussions", [])
    ) or "No community discussions available."

    content_text = strip_html(problem.get("content", ""))
    constraints = _extract_constraints(content_text)

    prompt = QUESTION_GENERATION_PROMPT.format(
        title=problem.get("title", "Unknown"),
        difficulty=problem.get("difficulty", "Unknown"),
        topics=", ".join(t["name"] for t in problem.get("topicTags", [])),
        description=content_text[:2000],
        constraints=constraints,
        top_discussions_summary=discussions_summary,
        official_solution_summary=(enriched.get("official_solution") or "Not available")[:500],
        hints="\n".join(problem.get("hints", [])) or "None provided",
        similar_questions=json.dumps(enriched.get("similar_questions", [])[:5]),
    )

    response = client.messages.create(
        model=settings.anthropic_model,
        max_tokens=4000,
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
        return _generate_minimal_bank(problem.get("title", "Unknown"))


def _extract_constraints(content: str) -> str:
    lower = content.lower()
    idx = lower.find("constraints")
    if idx != -1:
        return content[idx:idx + 500]
    import re
    constraints = re.findall(r'[\d]+\s*[<>=]+\s*\w+[^.]*', content)
    return "\n".join(constraints[:10]) if constraints else "Not extracted"


def _generate_minimal_bank(title_or_slug: str) -> dict:
    return {
        "before_coding": [
            {
                "question": "Before you start coding, can you walk me through your approach?",
                "purpose": "Tests structured thinking",
                "good_answer_signals": ["considers multiple approaches", "discusses complexity"],
                "when_to_ask": "always",
            }
        ],
        "during_coding": [],
        "after_solution": [
            {
                "question": "What's the time and space complexity of your solution?",
                "purpose": "Tests complexity analysis",
                "expected_answer_range": "Correct Big-O analysis",
                "good_answer_signals": ["correct time complexity", "discusses space tradeoff"],
            }
        ],
        "optimization_probes": [],
        "edge_case_probes": [],
        "follow_up_variations": [],
        "common_mistakes": [],
    }


async def _check_cache(title_slug: str) -> Optional[dict]:
    return None


async def _increment_usage(title_slug: str) -> None:
    pass


async def _save_to_cache(title_slug: str, enriched: dict, question_bank: dict) -> None:
    pass

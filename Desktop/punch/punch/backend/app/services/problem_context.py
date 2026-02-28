"""
Enrich problem with known follow-ups — used by problem_enricher and question_generator.
"""

from typing import Any


def enrich_problem_context(problem_data: dict, question_bank: dict) -> dict[str, Any]:
    """Merge problem data with question bank for interviewer context."""
    return {
        "problem": problem_data,
        "question_bank": question_bank,
    }

"""Report model — maps to Supabase reports table."""

from typing import Optional
from pydantic import BaseModel


class DimensionScore(BaseModel):
    score: int
    evidence: str


class Report(BaseModel):
    id: str
    session_id: str
    user_id: str
    problem_title_slug: str
    problem_title: str
    problem_difficulty: Optional[str] = None
    problem_topics: list[str] = []
    overall_score: int
    problem_understanding: int
    approach_strategy: int
    communication: int
    code_quality: int
    technical_depth: int
    composure: int
    strengths: list[str] = []
    areas_to_improve: list[str] = []
    specific_tips: list[str] = []
    ai_allowed_readiness: Optional[str] = None
    no_ai_readiness: Optional[str] = None
    ai_readiness_reasoning: Optional[str] = None
    next_practice_recommendation: Optional[str] = None
    full_report: dict = {}

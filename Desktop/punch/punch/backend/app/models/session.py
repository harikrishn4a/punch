"""Session model — maps to Supabase sessions table."""

from typing import Optional
from pydantic import BaseModel


class Session(BaseModel):
    id: str
    user_id: str
    problem_title_slug: str
    problem_title: str
    problem_difficulty: Optional[str] = None
    problem_topics: list[str] = []
    started_at: str
    ended_at: Optional[str] = None
    duration_seconds: Optional[int] = None
    status: str = "in_progress"
    transcript: list[dict] = []
    code_snapshots: list[dict] = []
    final_code: Optional[str] = None
    final_language: Optional[str] = None
    test_results: list[dict] = []
    question_bank_id: Optional[str] = None
    questions_asked: list[dict] = []

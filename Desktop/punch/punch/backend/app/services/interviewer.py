"""
Interview Orchestrator — manages the live interview session.
Maintains context with Claude; receives code updates; significance filtering; transcript for scoring.
"""

import time
import json
import hashlib
from typing import Optional

import anthropic

from app.config import settings
from app.prompts.interviewer_system import INTERVIEWER_SYSTEM_PROMPT

client = anthropic.Anthropic(api_key=settings.anthropic_api_key)


class InterviewOrchestrator:
    def __init__(
        self,
        session_id: str,
        problem_context: dict,
        question_bank: dict,
        initial_code: str,
        language: str,
    ):
        self.session_id = session_id
        self.problem = problem_context
        self.question_bank = question_bank
        self.language = language

        self.phase = "opening"
        self.started_at = time.time()
        self.transcript: list[dict] = []
        self.code_snapshots: list[dict] = []
        self.test_results: list[dict] = []

        self.current_code = initial_code
        self.last_code_hash = self._hash(initial_code)
        self.last_ai_response_time = 0
        self.last_code_change_time = time.time()

        self.system_prompt = self._build_system_prompt()

    def elapsed_seconds(self) -> int:
        return int(time.time() - self.started_at)

    async def get_opening_message(self) -> str:
        response = client.messages.create(
            model=settings.anthropic_model,
            max_tokens=300,
            system=self.system_prompt,
            messages=[
                {
                    "role": "user",
                    "content": (
                        "[SYSTEM: The interview has just started. The candidate has opened the problem. "
                        "Greet them briefly and ask them to walk through their initial approach before coding. "
                        "Keep it to 2-3 sentences. Be natural — this is a voice conversation.]"
                    ),
                }
            ],
        )
        opening = response.content[0].text
        self.transcript.append({"role": "ai", "content": opening, "timestamp": self.elapsed_seconds()})
        self.last_ai_response_time = time.time()
        return opening

    async def handle_user_message(self, content: str) -> Optional[str]:
        self.transcript.append({"role": "user", "content": content, "timestamp": self.elapsed_seconds()})
        self._maybe_advance_phase()
        messages = self._build_messages()

        response = client.messages.create(
            model=settings.anthropic_model,
            max_tokens=300,
            system=self.system_prompt,
            messages=messages,
        )

        ai_response = response.content[0].text
        self.transcript.append({"role": "ai", "content": ai_response, "timestamp": self.elapsed_seconds()})
        self.last_ai_response_time = time.time()
        return ai_response

    async def handle_code_update(
        self,
        code: str,
        language: str,
        event: str,
        test_result: Optional[dict] = None,
    ) -> Optional[str]:
        self.current_code = code
        self.language = language
        self.last_code_change_time = time.time()

        snapshot = {
            "code": code,
            "language": language,
            "event": event,
            "test_result": test_result,
            "timestamp": self.elapsed_seconds(),
        }
        self.code_snapshots.append(snapshot)

        if test_result:
            self.test_results.append({**test_result, "timestamp": self.elapsed_seconds()})

        # During solving phase, only respond to explicit events (run/submit/result)
        # Never proactively comment on code changes (FIX 3+6)
        if self.phase == "solving":
            if event not in ("result", "submit", "run"):
                return None

        if time.time() - self.last_ai_response_time < 45:
            if event not in ("result", "submit", "run"):
                return None

        if event == "result" and test_result:
            return await self._respond_to_event(
                f"[SYSTEM: The candidate just ran their code. "
                f"Result: {'PASSED' if test_result.get('passed') else 'FAILED'}. "
                f"Output: {test_result.get('output', 'N/A')}. "
                f"Expected: {test_result.get('expected', 'N/A')}. "
                f"Error: {test_result.get('error', 'None')}. "
                f"Respond briefly as the interviewer.]"
            )

        if event == "submit":
            self.phase = "review"
            return await self._respond_to_event(
                "[SYSTEM: The candidate just submitted their solution. "
                "Acknowledge briefly and ask them to walk you through it. "
                "Transition to review phase. One sentence only.]"
            )

        # Update hash but do NOT proactively comment on code changes (FIX 3+6)
        new_hash = self._hash(code)
        if new_hash != self.last_code_hash:
            self.last_code_hash = new_hash

        return None

    async def check_inactivity(self) -> Optional[str]:
        # Only nudge after 60s of silence AND if AI hasn't spoken in 60s (FIX 3)
        if time.time() - self.last_code_change_time > 60:
            if time.time() - self.last_ai_response_time > 60:
                return await self._respond_to_event(
                    "[SYSTEM: The candidate has been completely silent and idle for over 60 seconds. "
                    "Say ONLY 'What are you thinking?' — nothing else. One question, no hints.]"
                )
        return None

    async def end_session(self) -> str:
        self.phase = "ended"
        from app.services.scorer import score_interview

        report = await score_interview(
            problem_context=self.problem,
            transcript=self.transcript,
            code_snapshots=self.code_snapshots,
            test_results=self.test_results,
            question_bank=self.question_bank,
        )
        return "placeholder-report-id"

    async def _respond_to_event(self, system_event: str) -> str:
        messages = self._build_messages()
        messages.append({
            "role": "user",
            "content": system_event + f"\n\nCandidate's current code:\n```{self.language}\n{self.current_code}\n```",
        })

        response = client.messages.create(
            model=settings.anthropic_model,
            max_tokens=200,
            system=self.system_prompt,
            messages=messages,
        )

        ai_response = response.content[0].text
        self.transcript.append({"role": "ai", "content": ai_response, "timestamp": self.elapsed_seconds()})
        self.last_ai_response_time = time.time()
        return ai_response

    def _build_messages(self) -> list[dict]:
        messages = []
        for entry in self.transcript:
            messages.append({
                "role": "user" if entry["role"] == "user" else "assistant",
                "content": entry["content"],
            })
        return messages if messages else [{"role": "user", "content": "[waiting for candidate]"}]

    def _build_system_prompt(self) -> str:
        problem_json = json.dumps({
            "title": self.problem.get("title"),
            "difficulty": self.problem.get("difficulty"),
            "description": (self.problem.get("description") or "")[:2000],
            "topics": self.problem.get("topics", []),
        }, indent=2)
        user_code = self.current_code or "(no code yet)"
        return INTERVIEWER_SYSTEM_PROMPT.format(
            problem_json=problem_json,
            user_code=user_code,
        )

    def _maybe_advance_phase(self):
        elapsed = self.elapsed_seconds()
        user_messages = sum(1 for t in self.transcript if t["role"] == "user")

        if self.phase == "opening":
            # Hard cap: move to solving after 5 minutes OR 3 user exchanges (FIX 2)
            if elapsed > 300 or user_messages >= 3:
                self.phase = "solving"
        elif self.phase == "solving" and elapsed > 1500:  # 25 minutes
            self.phase = "review"

    def _hash(self, code: str) -> str:
        return hashlib.md5(code.encode()).hexdigest()

    def _diff_ratio(self, new_code: str) -> float:
        if not self.code_snapshots or len(self.code_snapshots) < 2:
            return 0.0
        prev = self.code_snapshots[-2].get("code", "")
        if not prev:
            return 1.0
        from difflib import SequenceMatcher
        return 1.0 - SequenceMatcher(None, prev, new_code).ratio()

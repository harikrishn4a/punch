"""
Interview Router — session lifecycle and WebSocket streaming.

POST /api/interview/start  → creates session (or resumes existing), returns sessionId
WS   /api/interview/ws/{session_id} → real-time interview stream
"""

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, HTTPException
from pydantic import BaseModel
from typing import Optional
import json
import uuid
import base64
import asyncio
import logging

from app.services.interviewer import InterviewOrchestrator
from app.services.question_generator import get_or_generate_questions
from app.services.voice import text_to_speech

logger = logging.getLogger(__name__)

router = APIRouter()

active_sessions: dict[str, InterviewOrchestrator] = {}


class StartSessionRequest(BaseModel):
    title_slug: str
    problem_context: dict
    current_code: str
    language: str
    user_id: Optional[str] = None
    session_id: Optional[str] = None  # pass existing ID to recover session


class StartSessionResponse(BaseModel):
    session_id: str
    question_bank_summary: str
    resumed: bool = False


async def send_ai_message(websocket: WebSocket, content: str, phase: str, timestamp: int):
    """Send AI text + ElevenLabs audio together in one WebSocket message."""
    audio_bytes = await text_to_speech(content)
    audio_b64 = base64.b64encode(audio_bytes).decode() if audio_bytes else None

    payload: dict = {
        "type": "ai_message",
        "content": content,
        "phase": phase,
        "timestamp": timestamp,
    }
    if audio_b64:
        payload["audio"] = audio_b64

    await websocket.send_json(payload)


@router.post("/start", response_model=StartSessionResponse)
async def start_session(req: StartSessionRequest):
    # Session recovery: if caller passes an existing session_id, reuse that orchestrator
    if req.session_id and req.session_id in active_sessions:
        logger.info(f"[Session] Recovering existing session {req.session_id}")
        return StartSessionResponse(
            session_id=req.session_id,
            question_bank_summary="Session resumed",
            resumed=True,
        )

    question_bank = await get_or_generate_questions(req.title_slug)

    session_id = req.session_id or str(uuid.uuid4())
    orchestrator = InterviewOrchestrator(
        session_id=session_id,
        problem_context=req.problem_context,
        question_bank=question_bank,
        initial_code=req.current_code,
        language=req.language,
    )

    active_sessions[session_id] = orchestrator

    return StartSessionResponse(
        session_id=session_id,
        question_bank_summary=f"Generated {sum(len(v) for v in question_bank.values() if isinstance(v, list))} problem-specific questions",
        resumed=False,
    )


@router.websocket("/ws/{session_id}")
async def interview_websocket(websocket: WebSocket, session_id: str):
    await websocket.accept()

    orchestrator = active_sessions.get(session_id)
    if not orchestrator:
        await websocket.send_json({"type": "error", "message": "Session not found"})
        await websocket.close()
        return

    # Confirm connection immediately so the UI unblocks
    await websocket.send_json({"type": "connected"})

    # Opening message — only send if session is fresh (no transcript yet)
    if not orchestrator.transcript:
        try:
            opening = await orchestrator.get_opening_message()
            await send_ai_message(websocket, opening, "opening", orchestrator.elapsed_seconds())
        except Exception as e:
            logger.error(f"[WS] Opening message error: {e}", exc_info=True)
            await websocket.send_json({"type": "error", "message": f"Failed to start: {str(e)}"})

    # Message buffer for debouncing rapid user_messages (FIX 8)
    message_buffer: list[str] = []
    buffer_task: Optional[asyncio.Task] = None

    async def flush_buffer():
        """Wait for silence, then process all buffered messages as one."""
        await asyncio.sleep(1.5)
        if message_buffer:
            combined = " ".join(message_buffer)
            message_buffer.clear()
            try:
                await websocket.send_json({"type": "ai_thinking"})
                response = await orchestrator.handle_user_message(combined)
                if response:
                    await send_ai_message(
                        websocket, response, orchestrator.phase, orchestrator.elapsed_seconds()
                    )
            except Exception as e:
                logger.error(f"[WS] Error processing buffered messages: {e}", exc_info=True)
                try:
                    await websocket.send_json({"type": "error", "message": "Error processing your message, please continue."})
                except Exception:
                    pass

    try:
        while True:
            raw = await websocket.receive_text()

            # --- Per-message try/except: bad messages never kill the loop ---
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json({"type": "error", "message": "Invalid JSON, please try again."})
                continue

            try:
                if msg["type"] == "user_message":
                    # Buffer + debounce so rapid back-to-back messages are merged
                    message_buffer.append(msg["content"])
                    if buffer_task and not buffer_task.done():
                        buffer_task.cancel()
                    buffer_task = asyncio.create_task(flush_buffer())

                elif msg["type"] == "code_update":
                    response = await orchestrator.handle_code_update(
                        code=msg["code"],
                        language=msg["language"],
                        event=msg["event"],
                        test_result=msg.get("testResult"),
                    )
                    if response:
                        await send_ai_message(
                            websocket, response, orchestrator.phase, orchestrator.elapsed_seconds()
                        )

                elif msg["type"] == "end_session":
                    # Cancel any pending buffer flush
                    if buffer_task and not buffer_task.done():
                        buffer_task.cancel()
                    await orchestrator.end_session()
                    await websocket.send_json({
                        "type": "session_ended",
                        "reportId": "placeholder-report-id",
                    })
                    break

                elif msg["type"] == "ping":
                    await websocket.send_json({"type": "pong"})

            except Exception as e:
                logger.error(f"[WS] Error handling message type={msg.get('type')}: {e}", exc_info=True)
                try:
                    await websocket.send_json({"type": "error", "message": "Internal error, continuing..."})
                except Exception:
                    pass
                # Always continue — never break on a single bad message
                continue

    except WebSocketDisconnect:
        logger.info(f"[WS] Client disconnected from session {session_id}")
        if buffer_task and not buffer_task.done():
            buffer_task.cancel()
        if session_id in active_sessions:
            try:
                await orchestrator.end_session()
            except Exception as e:
                logger.error(f"[WS] Error ending session on disconnect: {e}")
    finally:
        active_sessions.pop(session_id, None)


@router.post("/{session_id}/end")
async def end_session(session_id: str):
    orchestrator = active_sessions.get(session_id)
    if not orchestrator:
        raise HTTPException(status_code=404, detail="Session not found")

    await orchestrator.end_session()
    active_sessions.pop(session_id, None)

    return {"report_id": "placeholder-report-id"}

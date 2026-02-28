"""
ElevenLabs TTS service.
Converts text to speech and returns raw MP3 bytes.
"""

import httpx
from app.config import settings


ELEVENLABS_TTS_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"

# Model: eleven_turbo_v2_5 — lowest latency, still sounds great
TTS_MODEL = "eleven_turbo_v2_5"


async def text_to_speech(text: str) -> bytes | None:
    """
    Call ElevenLabs and return MP3 bytes, or None if not configured / on error.
    """
    if not settings.elevenlabs_api_key:
        return None

    url = ELEVENLABS_TTS_URL.format(voice_id=settings.elevenlabs_voice_id)

    payload = {
        "text": text,
        "model_id": TTS_MODEL,
        "voice_settings": {
            "stability": 0.5,
            "similarity_boost": 0.8,
            "style": 0.0,
            "use_speaker_boost": True,
            "speed": 1.12,
        },
    }

    async with httpx.AsyncClient(timeout=15) as client:
        try:
            resp = await client.post(
                url,
                json=payload,
                headers={
                    "xi-api-key": settings.elevenlabs_api_key,
                    "Content-Type": "application/json",
                    "Accept": "audio/mpeg",
                },
            )
            resp.raise_for_status()
            return resp.content
        except Exception as e:
            print(f"[ElevenLabs] TTS error: {e}")
            return None

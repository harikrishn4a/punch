"""
Configuration — loaded from environment variables.
"""

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-4-20250514"

    elevenlabs_api_key: str = ""
    elevenlabs_voice_id: str = "JBFqnCBsd6RMkjVDRZzb"  # "George" — professional male

    supabase_url: str = ""
    supabase_key: str = ""

    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""

    free_sessions_per_week: int = 3
    max_interview_duration_seconds: int = 1800
    question_bank_cache_days: int = 90

    leetcode_graphql_url: str = "https://leetcode.com/graphql"

    class Config:
        env_file = ".env"


settings = Settings()

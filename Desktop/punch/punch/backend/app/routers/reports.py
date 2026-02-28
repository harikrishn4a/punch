"""
Reports Router — fetch reports and dashboard data.
"""

from fastapi import APIRouter, HTTPException

router = APIRouter()


@router.get("/{report_id}")
async def get_report(report_id: str):
    """Get a single interview report by ID."""
    raise HTTPException(status_code=501, detail="Not yet implemented — connect to Supabase")


@router.get("/user/{user_id}")
async def get_user_reports(user_id: str, limit: int = 20, offset: int = 0):
    """Get all reports for a user (paginated)."""
    raise HTTPException(status_code=501, detail="Not yet implemented — connect to Supabase")


@router.get("/user/{user_id}/dashboard")
async def get_dashboard_data(user_id: str):
    """Get aggregated dashboard data: score trends, dimension averages, gaps."""
    raise HTTPException(status_code=501, detail="Not yet implemented — connect to Supabase")

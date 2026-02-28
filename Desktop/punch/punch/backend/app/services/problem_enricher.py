"""
Problem Enricher — pulls rich problem data from LeetCode GraphQL API.
"""

import httpx
import json
import re
from typing import Optional

from app.config import settings

LEETCODE_GRAPHQL = settings.leetcode_graphql_url


async def enrich_problem(title_slug: str) -> dict:
    async with httpx.AsyncClient(timeout=15.0) as client:
        problem_data = await _fetch_problem_details(client, title_slug)
        if not problem_data:
            return {"error": f"Problem not found: {title_slug}"}

        discussions = await _fetch_top_discussions(client, problem_data["questionId"])
        official_solution = await _fetch_official_solution(client, title_slug)

    return {
        "problem": problem_data,
        "top_discussions": discussions,
        "official_solution": official_solution,
        "similar_questions": _parse_similar(problem_data.get("similarQuestions", "[]")),
        "hints": problem_data.get("hints", []),
        "stats": _parse_stats(problem_data.get("stats", "{}")),
    }


async def _fetch_problem_details(client: httpx.AsyncClient, title_slug: str) -> Optional[dict]:
    query = """
    query getQuestionDetail($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
            questionId
            title
            titleSlug
            difficulty
            content
            topicTags { name slug }
            hints
            similarQuestions
            codeSnippets { lang langSlug code }
            sampleTestCase
            exampleTestcases
            stats
            categoryTitle
        }
    }
    """
    try:
        resp = await client.post(
            LEETCODE_GRAPHQL,
            json={"query": query, "variables": {"titleSlug": title_slug}},
            headers={"Content-Type": "application/json", "Referer": "https://leetcode.com"},
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("data", {}).get("question")
    except Exception as e:
        print(f"Error fetching problem details: {e}")
        return None


async def _fetch_top_discussions(client: httpx.AsyncClient, question_id: str, count: int = 5) -> list[dict]:
    query = """
    query getTopDiscussions($questionId: String!, $first: Int!, $orderBy: TopicSortingOption) {
        questionTopicsList(questionId: $questionId, orderBy: $orderBy, first: $first) {
            edges {
                node {
                    title
                    post {
                        content
                        voteCount
                    }
                }
            }
        }
    }
    """
    try:
        resp = await client.post(
            LEETCODE_GRAPHQL,
            json={
                "query": query,
                "variables": {
                    "questionId": question_id,
                    "first": count,
                    "orderBy": "most_votes",
                },
            },
            headers={"Content-Type": "application/json", "Referer": "https://leetcode.com"},
        )
        resp.raise_for_status()
        data = resp.json()
        edges = data.get("data", {}).get("questionTopicsList", {}).get("edges", [])
        return [
            {
                "title": edge["node"]["title"],
                "content": _truncate(edge["node"]["post"]["content"], 500),
                "votes": edge["node"]["post"]["voteCount"],
            }
            for edge in edges
        ]
    except Exception as e:
        print(f"Error fetching discussions: {e}")
        return []


async def _fetch_official_solution(client: httpx.AsyncClient, title_slug: str) -> Optional[str]:
    query = """
    query getOfficialSolution($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
            solution {
                content
            }
        }
    }
    """
    try:
        resp = await client.post(
            LEETCODE_GRAPHQL,
            json={"query": query, "variables": {"titleSlug": title_slug}},
            headers={"Content-Type": "application/json", "Referer": "https://leetcode.com"},
        )
        resp.raise_for_status()
        data = resp.json()
        solution = data.get("data", {}).get("question", {}).get("solution")
        if solution and solution.get("content"):
            return _truncate(solution["content"], 1500)
        return None
    except Exception:
        return None


def _parse_similar(similar_json: str) -> list[dict]:
    try:
        return json.loads(similar_json) if similar_json else []
    except json.JSONDecodeError:
        return []


def _parse_stats(stats_json: str) -> dict:
    try:
        return json.loads(stats_json) if stats_json else {}
    except json.JSONDecodeError:
        return {}


def _truncate(text: str, max_len: int) -> str:
    if len(text) <= max_len:
        return text
    return text[:max_len] + "..."


def strip_html(html: str) -> str:
    clean = re.sub(r'<[^>]+>', '', html)
    clean = re.sub(r'\s+', ' ', clean).strip()
    return clean

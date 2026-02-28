/**
 * Backend API client for extension.
 * Configure base URL for interview and reports endpoints.
 */

const API_BASE = (import.meta as any).env?.VITE_API_BASE ?? 'http://localhost:8000';

export async function startInterview(params: {
  title_slug: string;
  problem_context: Record<string, unknown>;
  current_code: string;
  language: string;
  user_id?: string;
  session_id?: string;
}) {
  const res = await fetch(`${API_BASE}/api/interview/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function getReport(reportId: string) {
  const res = await fetch(`${API_BASE}/api/reports/${reportId}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function getUserReports(userId: string, limit = 20, offset = 0) {
  const res = await fetch(
    `${API_BASE}/api/reports/user/${userId}?limit=${limit}&offset=${offset}`
  );
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function getDashboardData(userId: string) {
  const res = await fetch(`${API_BASE}/api/reports/user/${userId}/dashboard`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export function getWebSocketUrl(sessionId: string): string {
  const base = API_BASE.replace(/^http/, 'ws');
  return `${base}/api/interview/ws/${sessionId}`;
}

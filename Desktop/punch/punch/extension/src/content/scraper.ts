/**
 * LeetCode DOM scraping logic.
 * Extracts problem context and code from the page.
 */

import type { ProblemContext, CodeSnapshot } from '../sidepanel/lib/types';

export function scrapeProblem(): ProblemContext | null {
  try {
    const titleSlug = extractTitleSlug();
    if (!titleSlug) return null;

    const title = scrapeText([
      '[data-cy="question-title"]',
      'div[class*="text-title-large"]',
      'a[class*="title"]',
    ]) || titleSlug.replace(/-/g, ' ');

    const difficulty = scrapeDifficulty();
    const description = scrapeDescription();
    const topics = scrapeTopics();

    return {
      title,
      titleSlug,
      difficulty,
      description,
      examples: extractExamples(description),
      constraints: extractConstraints(description),
      topics,
      hints: [],
      relatedProblems: [],
      url: window.location.href,
    };
  } catch (e) {
    console.error('[LeetCode Interview Trainer] Scraping error:', e);
    return null;
  }
}

function extractTitleSlug(): string | null {
  const match = window.location.pathname.match(/\/problems\/([^/]+)/);
  return match ? match[1] : null;
}

function scrapeText(selectors: string[]): string | null {
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el?.textContent?.trim()) return el.textContent.trim();
  }
  return null;
}

function scrapeDifficulty(): string {
  const diffEl = document.querySelector(
    'div[class*="text-difficulty-easy"], ' +
    'div[class*="text-difficulty-medium"], ' +
    'div[class*="text-difficulty-hard"], ' +
    'span[class*="text-difficulty"]'
  );
  if (diffEl) {
    const text = diffEl.textContent?.trim().toLowerCase() || '';
    if (text.includes('easy')) return 'Easy';
    if (text.includes('medium')) return 'Medium';
    if (text.includes('hard')) return 'Hard';
  }
  return 'Unknown';
}

function scrapeDescription(): string {
  const descEl = document.querySelector(
    '[data-track-load="description_content"], ' +
    'div[class*="elfjS"], ' +
    'div[class*="_1l1MA"]'
  );
  return descEl?.textContent?.trim() || '';
}

function scrapeTopics(): string[] {
  const topicEls = document.querySelectorAll('a[href*="/tag/"]');
  return Array.from(topicEls)
    .map(el => el.textContent?.trim() || '')
    .filter(Boolean);
}

function extractExamples(description: string): string[] {
  const examples: string[] = [];
  const regex = /Example \d+:?\s*([\s\S]*?)(?=Example \d+:|Constraints:|$)/gi;
  let match;
  while ((match = regex.exec(description)) !== null) {
    examples.push(match[1].trim());
  }
  return examples;
}

function extractConstraints(description: string): string[] {
  const idx = description.toLowerCase().indexOf('constraints');
  if (idx === -1) return [];
  const constraintText = description.slice(idx);
  return constraintText.split('\n').filter(l => l.trim()).slice(0, 10);
}

export function getEditorCode(): string | null {
  const viewLines = document.querySelector('.view-lines');
  if (viewLines) {
    return Array.from(viewLines.querySelectorAll('.view-line'))
      .map(line => line.textContent || '')
      .join('\n');
  }
  return null;
}

export function getSelectedLanguage(): string {
  const langBtn = document.querySelector(
    'button[id*="headlessui-listbox-button"], ' +
    'div[class*="ant-select-selection-item"], ' +
    'button[class*="rounded-lg"]'
  );
  return langBtn?.textContent?.trim()?.toLowerCase() || 'unknown';
}

export function extractResultField(container: HTMLElement, label: string): string | null {
  const els = container.querySelectorAll('*');
  for (const el of els) {
    if (el.textContent?.trim().startsWith(label)) {
      const next = el.nextElementSibling;
      return next?.textContent?.trim() || null;
    }
  }
  return null;
}

/**
 * Content Script — runs on leetcode.com/problems/*
 * Entry point: detects LC pages, uses scraper for context, observes code, sends messages.
 */

import type { ProblemContext, CodeSnapshot, ContentMessage } from '../sidepanel/lib/types';
import { scrapeProblem, getEditorCode, getSelectedLanguage, extractResultField } from './scraper';

// FIX 9: Guard against double-injection when service worker injects into an already-running tab
if ((window as any).__LEETCODE_TRAINER_INJECTED__) {
  console.log('[LeetCode Interview Trainer] Already running, skipping re-init');
} else {
  (window as any).__LEETCODE_TRAINER_INJECTED__ = true;
  console.log('[LeetCode Interview Trainer] Content script loaded');
  bootstrap();
}

function bootstrap() {
  const observer = new MutationObserver(() => {
    if (detectProblemPage()) {
      observer.disconnect();
      init();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  if (detectProblemPage()) {
    observer.disconnect();
    init();
  }
}

function detectProblemPage(): boolean {
  return (
    window.location.pathname.startsWith('/problems/') &&
    document.querySelector('.view-lines') !== null
  );
}

function init() {
  console.log('[LeetCode Interview Trainer] Problem page detected, initializing...');
  const problem = scrapeProblem();
  if (problem) {
    sendMessage({ type: 'PROBLEM_DETECTED', payload: problem });
  }
  startCodeObserver();
  watchNavigation();
}

let lastCode = '';
let lastLanguage = '';

function startCodeObserver() {
  setInterval(() => {
    const code = getEditorCode();
    const language = getSelectedLanguage();

    if (code !== null && (code !== lastCode || language !== lastLanguage)) {
      const changed = lastCode !== '' && code !== lastCode;
      lastCode = code;
      lastLanguage = language;

      if (changed) {
        sendCodeUpdate({
          code,
          language,
          cursorLine: null,
          timestamp: Date.now(),
          event: 'typing',
        });
      }
    }
  }, 2000);

  document.addEventListener('click', handleButtonClick, true);
  watchTestResults();
}

function handleButtonClick(e: MouseEvent) {
  const target = e.target as HTMLElement;
  const button = target.closest('button');
  if (!button) return;

  const text = button.textContent?.trim().toLowerCase() || '';
  const code = getEditorCode() || lastCode;

  if (text.includes('run') && !text.includes('runtime')) {
    sendCodeUpdate({
      code,
      language: lastLanguage,
      cursorLine: null,
      timestamp: Date.now(),
      event: 'run',
    });
  }

  if (text.includes('submit')) {
    sendCodeUpdate({
      code,
      language: lastLanguage,
      cursorLine: null,
      timestamp: Date.now(),
      event: 'submit',
    });
  }
}

function watchTestResults() {
  const resultObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        const text = node.textContent || '';

        if (
          text.includes('Accepted') ||
          text.includes('Wrong Answer') ||
          text.includes('Time Limit Exceeded') ||
          text.includes('Runtime Error') ||
          text.includes('Memory Limit Exceeded') ||
          text.includes('Compile Error')
        ) {
          const passed = text.includes('Accepted');
          sendCodeUpdate({
            code: lastCode,
            language: lastLanguage,
            cursorLine: null,
            timestamp: Date.now(),
            event: 'result',
            testResult: {
              passed,
              output: extractResultField(node, 'Output') || '',
              expected: extractResultField(node, 'Expected') || '',
              error: !passed ? text.split('\n')[0] : undefined,
            },
          });
        }
      }
    }
  });

  resultObserver.observe(document.body, { childList: true, subtree: true });
}

function sendMessage(message: ContentMessage) {
  try {
    chrome.runtime.sendMessage(message);
  } catch (e) {
    console.warn('[LeetCode Interview Trainer] Failed to send message:', e);
  }
}

function sendCodeUpdate(snapshot: CodeSnapshot) {
  sendMessage({ type: 'CODE_UPDATE', payload: snapshot });
}

function watchNavigation() {
  let currentPath = window.location.pathname;
  setInterval(() => {
    if (window.location.pathname !== currentPath) {
      currentPath = window.location.pathname;
      sendMessage({ type: 'PAGE_CHANGED', payload: { url: currentPath } });

      if (currentPath.startsWith('/problems/')) {
        setTimeout(() => {
          const problem = scrapeProblem();
          if (problem) {
            sendMessage({ type: 'PROBLEM_DETECTED', payload: problem });
          }
        }, 2000);
      }
    }
  }, 1000);
}

// Listen for messages from service worker and side panel
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  // FIX 9: PING — lets service worker check if content script is already running
  if (request.type === 'PING') {
    sendResponse({ type: 'PONG', injected: true });
    return true;
  }

  // FIX 9: REQUEST_SCRAPE — side panel asks for immediate problem data on mount
  if (request.type === 'REQUEST_SCRAPE') {
    const problem = scrapeProblem();
    if (problem) {
      sendMessage({ type: 'PROBLEM_DETECTED', payload: problem });
    }
    sendResponse({ scraped: !!problem });
    return true;
  }

  if (request.type === 'GET_CODE') {
    const code = getEditorCode() || lastCode || '';
    const language = getSelectedLanguage() || lastLanguage || 'javascript';
    sendResponse({ code, language });
    return true;
  }
});

function scrapeProblem() {
  try {
    const titleSlug = extractTitleSlug();
    if (!titleSlug) return null;
    const title = scrapeText([
      '[data-cy="question-title"]',
      'div[class*="text-title-large"]',
      'a[class*="title"]'
    ]) || titleSlug.replace(/-/g, " ");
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
      url: window.location.href
    };
  } catch (e) {
    console.error("[LeetCode Interview Trainer] Scraping error:", e);
    return null;
  }
}
function extractTitleSlug() {
  const match = window.location.pathname.match(/\/problems\/([^/]+)/);
  return match ? match[1] : null;
}
function scrapeText(selectors) {
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el?.textContent?.trim()) return el.textContent.trim();
  }
  return null;
}
function scrapeDifficulty() {
  const diffEl = document.querySelector(
    'div[class*="text-difficulty-easy"], div[class*="text-difficulty-medium"], div[class*="text-difficulty-hard"], span[class*="text-difficulty"]'
  );
  if (diffEl) {
    const text = diffEl.textContent?.trim().toLowerCase() || "";
    if (text.includes("easy")) return "Easy";
    if (text.includes("medium")) return "Medium";
    if (text.includes("hard")) return "Hard";
  }
  return "Unknown";
}
function scrapeDescription() {
  const descEl = document.querySelector(
    '[data-track-load="description_content"], div[class*="elfjS"], div[class*="_1l1MA"]'
  );
  return descEl?.textContent?.trim() || "";
}
function scrapeTopics() {
  const topicEls = document.querySelectorAll('a[href*="/tag/"]');
  return Array.from(topicEls).map((el) => el.textContent?.trim() || "").filter(Boolean);
}
function extractExamples(description) {
  const examples = [];
  const regex = /Example \d+:?\s*([\s\S]*?)(?=Example \d+:|Constraints:|$)/gi;
  let match;
  while ((match = regex.exec(description)) !== null) {
    examples.push(match[1].trim());
  }
  return examples;
}
function extractConstraints(description) {
  const idx = description.toLowerCase().indexOf("constraints");
  if (idx === -1) return [];
  const constraintText = description.slice(idx);
  return constraintText.split("\n").filter((l) => l.trim()).slice(0, 10);
}
function getEditorCode() {
  const viewLines = document.querySelector(".view-lines");
  if (viewLines) {
    return Array.from(viewLines.querySelectorAll(".view-line")).map((line) => line.textContent || "").join("\n");
  }
  return null;
}
function getSelectedLanguage() {
  const langBtn = document.querySelector(
    'button[id*="headlessui-listbox-button"], div[class*="ant-select-selection-item"], button[class*="rounded-lg"]'
  );
  return langBtn?.textContent?.trim()?.toLowerCase() || "unknown";
}
function extractResultField(container, label) {
  const els = container.querySelectorAll("*");
  for (const el of els) {
    if (el.textContent?.trim().startsWith(label)) {
      const next = el.nextElementSibling;
      return next?.textContent?.trim() || null;
    }
  }
  return null;
}

if (window.__LEETCODE_TRAINER_INJECTED__) {
  console.log("[LeetCode Interview Trainer] Already running, skipping re-init");
} else {
  window.__LEETCODE_TRAINER_INJECTED__ = true;
  console.log("[LeetCode Interview Trainer] Content script loaded");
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
function detectProblemPage() {
  return window.location.pathname.startsWith("/problems/") && document.querySelector(".view-lines") !== null;
}
function init() {
  console.log("[LeetCode Interview Trainer] Problem page detected, initializing...");
  const problem = scrapeProblem();
  if (problem) {
    sendMessage({ type: "PROBLEM_DETECTED", payload: problem });
  }
  startCodeObserver();
  watchNavigation();
}
let lastCode = "";
let lastLanguage = "";
function startCodeObserver() {
  setInterval(() => {
    const code = getEditorCode();
    const language = getSelectedLanguage();
    if (code !== null && (code !== lastCode || language !== lastLanguage)) {
      const changed = lastCode !== "" && code !== lastCode;
      lastCode = code;
      lastLanguage = language;
      if (changed) {
        sendCodeUpdate({
          code,
          language,
          cursorLine: null,
          timestamp: Date.now(),
          event: "typing"
        });
      }
    }
  }, 2e3);
  document.addEventListener("click", handleButtonClick, true);
  watchTestResults();
}
function handleButtonClick(e) {
  const target = e.target;
  const button = target.closest("button");
  if (!button) return;
  const text = button.textContent?.trim().toLowerCase() || "";
  const code = getEditorCode() || lastCode;
  if (text.includes("run") && !text.includes("runtime")) {
    sendCodeUpdate({
      code,
      language: lastLanguage,
      cursorLine: null,
      timestamp: Date.now(),
      event: "run"
    });
  }
  if (text.includes("submit")) {
    sendCodeUpdate({
      code,
      language: lastLanguage,
      cursorLine: null,
      timestamp: Date.now(),
      event: "submit"
    });
  }
}
function watchTestResults() {
  const resultObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        const text = node.textContent || "";
        if (text.includes("Accepted") || text.includes("Wrong Answer") || text.includes("Time Limit Exceeded") || text.includes("Runtime Error") || text.includes("Memory Limit Exceeded") || text.includes("Compile Error")) {
          const passed = text.includes("Accepted");
          sendCodeUpdate({
            code: lastCode,
            language: lastLanguage,
            cursorLine: null,
            timestamp: Date.now(),
            event: "result",
            testResult: {
              passed,
              output: extractResultField(node, "Output") || "",
              expected: extractResultField(node, "Expected") || "",
              error: !passed ? text.split("\n")[0] : void 0
            }
          });
        }
      }
    }
  });
  resultObserver.observe(document.body, { childList: true, subtree: true });
}
function sendMessage(message) {
  try {
    chrome.runtime.sendMessage(message);
  } catch (e) {
    console.warn("[LeetCode Interview Trainer] Failed to send message:", e);
  }
}
function sendCodeUpdate(snapshot) {
  sendMessage({ type: "CODE_UPDATE", payload: snapshot });
}
function watchNavigation() {
  let currentPath = window.location.pathname;
  setInterval(() => {
    if (window.location.pathname !== currentPath) {
      currentPath = window.location.pathname;
      sendMessage({ type: "PAGE_CHANGED", payload: { url: currentPath } });
      if (currentPath.startsWith("/problems/")) {
        setTimeout(() => {
          const problem = scrapeProblem();
          if (problem) {
            sendMessage({ type: "PROBLEM_DETECTED", payload: problem });
          }
        }, 2e3);
      }
    }
  }, 1e3);
}
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === "PING") {
    sendResponse({ type: "PONG", injected: true });
    return true;
  }
  if (request.type === "REQUEST_SCRAPE") {
    const problem = scrapeProblem();
    if (problem) {
      sendMessage({ type: "PROBLEM_DETECTED", payload: problem });
    }
    sendResponse({ scraped: !!problem });
    return true;
  }
  if (request.type === "GET_CODE") {
    const code = getEditorCode() || lastCode || "";
    const language = getSelectedLanguage();
    sendResponse({ code, language });
    return true;
  }
});

import { useState, useEffect } from 'react';
import type { ProblemContext, ContentMessage } from './lib/types';
import Interview from './pages/Interview';
import Report from './pages/Report';
import Dashboard from './pages/Dashboard';

type View = 'home' | 'interview' | 'report' | 'dashboard';

export default function App() {
  const [view, setView] = useState<View>('home');
  const [problem, setProblem] = useState<ProblemContext | null>(null);

  useEffect(() => {
    // Passive listener — handles PROBLEM_DETECTED pushed from content script
    const listener = (
      message: ContentMessage,
      _sender: chrome.runtime.MessageSender,
      _sendResponse: (response?: unknown) => void
    ) => {
      if (message.type === 'PROBLEM_DETECTED') {
        setProblem(message.payload);
      }
    };
    chrome.runtime.onMessage.addListener(listener);

    // FIX 9: On mount, ensure content script is running and request a scrape.
    // action.onClicked does NOT fire when openPanelOnActionClick=true, so we
    // handle injection here in the side panel itself.
    const ensureContentScriptAndScrape = async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !tab.url?.match(/leetcode\.com\/problems\/.+/)) return;

        const tabId = tab.id;

        // Step 1: try sending REQUEST_SCRAPE — works if content script is already running
        try {
          await chrome.tabs.sendMessage(tabId, { type: 'REQUEST_SCRAPE' });
          return; // content script was already there, scrape triggered
        } catch {
          // Content script not running — inject it now
        }

        // Step 2: inject content script
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ['src/content/inject.js'],
          });
        } catch (e) {
          console.warn('[App] Could not inject content script:', e);
          return;
        }

        // Step 3: small delay for script to initialise, then request scrape
        await new Promise(r => setTimeout(r, 500));
        chrome.tabs.sendMessage(tabId, { type: 'REQUEST_SCRAPE' }).catch(() => {});
      } catch (e) {
        console.warn('[App] ensureContentScriptAndScrape failed:', e);
      }
    };
    ensureContentScriptAndScrape();

    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  return (
    <div className="h-screen flex flex-col bg-gray-950 text-white">
      <header className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
        <h1 className="text-sm font-semibold tracking-tight">Interview Trainer</h1>
        <nav className="flex gap-2">
          <button
            onClick={() => setView('home')}
            className={`text-xs px-2 py-1 rounded ${view === 'home' ? 'bg-gray-800' : 'hover:bg-gray-800/50'}`}
          >
            Home
          </button>
          <button
            onClick={() => setView('dashboard')}
            className={`text-xs px-2 py-1 rounded ${view === 'dashboard' ? 'bg-gray-800' : 'hover:bg-gray-800/50'}`}
          >
            Dashboard
          </button>
        </nav>
      </header>

      <main className="flex-1 overflow-y-auto p-4">
        {view === 'home' && (
          <div className="flex flex-col items-center justify-center h-full gap-4 text-center">
            {problem ? (
              <>
                <div className="text-xs text-gray-500 uppercase tracking-wider">Detected Problem</div>
                <h2 className="text-lg font-bold">{problem.title}</h2>
                <span className={`text-xs px-2 py-0.5 rounded-full ${
                  problem.difficulty === 'Easy' ? 'bg-green-900 text-green-300' :
                  problem.difficulty === 'Medium' ? 'bg-yellow-900 text-yellow-300' :
                  'bg-red-900 text-red-300'
                }`}>
                  {problem.difficulty}
                </span>
                <div className="flex flex-wrap gap-1 justify-center">
                  {problem.topics.map(t => (
                    <span key={t} className="text-xs bg-gray-800 px-2 py-0.5 rounded">{t}</span>
                  ))}
                </div>
                <button
                  onClick={() => setView('interview')}
                  className="mt-4 bg-blue-600 hover:bg-blue-500 text-white px-6 py-2.5 rounded-lg font-medium text-sm transition-colors"
                >
                  Start Interview
                </button>
              </>
            ) : (
              <>
                <div className="text-gray-500 text-sm">
                  Navigate to a LeetCode problem to get started.
                </div>
                <div className="text-gray-600 text-xs">
                  The extension will automatically detect the problem.
                </div>
              </>
            )}
          </div>
        )}

        {view === 'interview' && problem && (
          <Interview problem={problem} onEnd={() => setView('report')} onBack={() => setView('home')} />
        )}

        {view === 'report' && (
          <Report onBack={() => setView('home')} />
        )}

        {view === 'dashboard' && (
          <Dashboard />
        )}
      </main>
    </div>
  );
}

/**
 * Service Worker (Background Script)
 * Opens side panel on icon click.
 * Note: action.onClicked does NOT fire when openPanelOnActionClick=true,
 * so content script injection is handled by App.tsx on mount instead.
 */

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

console.log('[LeetCode Interview Trainer] Service worker loaded');

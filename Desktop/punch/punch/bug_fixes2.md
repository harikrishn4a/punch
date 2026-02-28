# BUGFIXES_ADDENDUM.md
# Additional Fixes: Auto-Detection + Human-Like Conversation
# Hand this file to Claude Code alongside BUGFIXES_AND_UX_IMPROVEMENTS.md

---

## FIX 9: P0 — Content Script Doesn't Run on Already-Open LeetCode Tabs

### User Complaint
> "Whenever I am already on LeetCode and I click the browser extension,
> I have to refresh the page before the problem is detected."

### Root Cause
Chrome's Manifest V3 content scripts declared in `manifest.json` only inject
when the page is loaded fresh (at `document_idle`). If the user is already
on a LeetCode problem page and THEN clicks the extension icon to open the
side panel, the content script was never injected into that tab. The side panel
opens, listens for `PROBLEM_DETECTED` messages, but the content script isn't
running — so nothing happens until the user refreshes.

### Fix Specification

**Three-pronged approach:**

#### A) Service worker programmatically injects content script on side panel open

**File: `extension/src/background/service-worker.ts`**

When the extension icon is clicked (opening the side panel), the service worker
should check if the current tab is a LeetCode problem page and, if so,
programmatically inject the content script.

```typescript
// extension/src/background/service-worker.ts

// Add "scripting" to manifest.json permissions
// (already have "activeTab" which grants scripting access to the active tab)

chrome.action.onClicked.addListener(async (tab) => {
  // Open the side panel
  if (tab.id) {
    chrome.sidePanel.open({ tabId: tab.id });
  }

  // If we're on a LeetCode problem page, inject the content script
  // This handles the "already on the page" case
  if (tab.id && tab.url?.match(/https:\/\/leetcode\.com\/problems\/.+/)) {
    try {
      // Check if content script is already running by trying to message it
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'PING' })
        .catch(() => null);

      if (!response) {
        // Content script not running — inject it now
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['src/content/inject.js'],
        });
        console.log('[Service Worker] Injected content script into existing tab');
      }
    } catch (e) {
      // If messaging fails, script isn't there — inject it
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['src/content/inject.js'],
        });
      } catch (injErr) {
        console.warn('[Service Worker] Failed to inject content script:', injErr);
      }
    }
  }
});

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
```

#### B) Content script responds to PING so we can detect if it's already injected

**File: `extension/src/content/inject.ts`**

Add at the top of the content script:

```typescript
// Respond to PING from service worker to confirm we're running
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'PING') {
    sendResponse({ type: 'PONG', injected: true });
    return true;
  }

  // Side panel requesting immediate scrape (for when it opens after content script)
  if (msg.type === 'REQUEST_SCRAPE') {
    const problem = scrapeProblem();
    if (problem) {
      sendMessage({ type: 'PROBLEM_DETECTED', payload: problem });
    }
    sendResponse({ scraped: !!problem });
    return true;
  }
});

// Guard against double-injection
if ((window as any).__LEETCODE_TRAINER_INJECTED__) {
  console.log('[LeetCode Interview Trainer] Content script already running, skipping.');
} else {
  (window as any).__LEETCODE_TRAINER_INJECTED__ = true;
  // ... rest of init() logic
}
```

#### C) Side panel requests a scrape on mount (don't just wait passively)

**File: `extension/src/sidepanel/App.tsx`**

When the side panel mounts, it should actively request the current problem
from the content script instead of passively waiting for a message:

```typescript
useEffect(() => {
  // Actively request problem data from content script on mount
  // This handles: side panel opens AFTER content script is already running
  const requestScrape = async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && tab.url?.match(/leetcode\.com\/problems\/.+/)) {
        chrome.tabs.sendMessage(tab.id, { type: 'REQUEST_SCRAPE' });
      }
    } catch (e) {
      // Content script may not be ready yet — that's fine, it'll send PROBLEM_DETECTED when it is
    }
  };

  requestScrape();

  // Also listen for the standard passive message
  const listener = (message: ContentMessage) => {
    if (message.type === 'PROBLEM_DETECTED') {
      setProblem(message.payload);
    }
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => chrome.runtime.onMessage.removeListener(listener);
}, []);
```

#### D) Update manifest.json permissions

```json
{
  "permissions": [
    "sidePanel",
    "activeTab",
    "storage",
    "identity",
    "scripting"    // ← ADD THIS
  ]
}
```

**Result:** No matter the order of operations — user opens LeetCode first then
clicks extension, or clicks extension first then navigates to LeetCode — the
problem is always detected without a refresh.

**Priority: P0 — blocks first-use experience.**

---

## FIX 10: COMPREHENSIVE — Make It Sound Like Talking to a Human

### User's Core Ask
> "Make it as close as possible to talking to a human, in terms of listening,
> interjecting and speaking."

This isn't one fix — it's a set of tuning parameters across the ElevenLabs
agent config, the system prompt, and the extension's voice handling. Below is
a complete spec for human-like conversation, grounded in how ElevenLabs'
Conversational AI 2.0 turn-taking actually works.

### 10A) ElevenLabs Agent Configuration for Natural Conversation

ElevenLabs Conversational AI 2.0 has a built-in turn-taking model that
analyzes conversational cues like "um," "ah," pauses, and intonation to
determine when to speak and when to wait. Configure these settings in the
agent's Advanced tab:

```json
{
  "conversation_config": {
    "agent": {
      "prompt": {
        "llm": "claude-sonnet-4-20250514",
        "temperature": 0.7
      },
      "language": "en",
      "max_tokens": 150,
      "first_message": "Hey, thanks for joining. We've got 30 minutes. Go ahead and read through the problem, then tell me how you'd approach it."
    },
    "tts": {
      "model_id": "eleven_v3_conversational",
      "voice_id": "<chosen_voice>",
      "optimize_streaming_latency": 3,
      "stability": 0.5,
      "similarity_boost": 0.8,
      "speed": 1.12
    },
    "conversation": {
      "turn_timeout": 25,
      "silence_timeout": 60,
      "max_duration_seconds": 1860,
      "client_events": ["interruption"]
    },
    "turn_taking": {
      "turn_eagerness": "patient"
    }
  }
}
```

**Setting-by-setting rationale:**

| Setting | Value | Why |
|---------|-------|-----|
| `speed` | `1.12` | Slightly faster than default. Real interviewers don't speak slowly and deliberately — they speak at normal conversational pace. This shaves ~1s off every response without sounding rushed. |
| `optimize_streaming_latency` | `3` (out of 4) | Aggressive latency optimization. Prioritizes speed over perfect audio quality. The user wants FAST responses. |
| `stability` | `0.5` | Lower stability = more natural vocal variation. Higher values sound monotone and robotic. Real humans have pitch variation. |
| `turn_timeout` | `25s` | How long to wait in silence before prompting. 25 seconds is appropriate for a coding interview — the candidate is often thinking/typing silently. The system prompt handles the nudge, not an auto-prompt. |
| `silence_timeout` | `60s` | Don't auto-end the call during long coding stretches. Candidates can be typing silently for over a minute. |
| `turn_eagerness` | `patient` | CRITICAL. This controls how quickly the AI jumps in after detecting a pause. "Patient" means it waits longer before taking its turn, which prevents the AI from cutting off the user mid-thought. For a coding interview where the candidate is thinking aloud with pauses, this is essential. |
| `interruption` enabled | `true` | The user should be able to interrupt the AI mid-sentence (e.g., "Actually wait—" or "Oh I see—"). Real human conversations have interruptions. |
| `max_tokens` | `150` | Hard cap on response length. Forces concise responses. 150 tokens ≈ 2-3 short sentences spoken aloud. Prevents monologuing. |

### 10B) System Prompt Additions for Human-Like Speech Patterns

Add these to the existing system prompt (from BUGFIXES_AND_UX_IMPROVEMENTS.md):

```
## SOUNDING HUMAN [NEW SECTION]

You are in a real-time voice conversation. Every millisecond of latency and
every unnecessary word degrades the experience. Follow these rules:

RESPONSE LENGTH:
- During the solving phase: ONE sentence. Maximum. Period.
- During opening and review: Two sentences maximum.
- If you can say it in 5 words, do NOT use 15.
- Bad: "That's a really great approach, I think that could definitely work well for this problem."
- Good: "Solid approach. Go ahead."

NATURAL SPEECH PATTERNS:
- Start responses with brief acknowledgments when appropriate: "Mm-hm.", "Right.", "Okay.", "Got it.", "Sure."
- Vary these. Never use the same one twice in a row.
- Use contractions: "that's", "you're", "what's", "don't", "won't" — never "that is", "you are", "what is".
- Use casual phrasing: "Walk me through that" not "Could you please elaborate on your approach?"
- Occasional filler is natural: "So..." or "Okay, so..." to start a thought.
- NEVER use formal transitions like "Furthermore," "Additionally," "Moreover," "In that case,"

PACING AND TURN-TAKING:
- After you finish speaking, STOP. Do not add follow-up questions to fill silence.
- If the candidate pauses mid-sentence, WAIT. Do not jump in. They're thinking.
- If the candidate says "um" or "uh", that means they're still talking. Do NOT interrupt.
- If they trail off ("so I would... hmm..."), wait 3-4 seconds before responding.
- Your response should feel like it comes AFTER a natural beat, not instantly.

THINGS HUMANS NEVER DO IN INTERVIEWS (so don't do them):
- List multiple questions in one turn. Ask ONE thing, then shut up.
- Summarize what the candidate just said back to them. They know what they said.
- Say "Great question!" or "That's a great point!" — interviewers don't cheerfully validate.
- Say "Let me know if you need any help." — interviewers don't offer help preemptively.
- Use phrases like "I notice that..." or "I can see that..." repeatedly.
- Narrate what phase of the interview you're in.
```

### 10C) Extension-Side Voice UX for Call-Like Experience

**File: `extension/src/sidepanel/hooks/useVoice.ts`**

The voice interface should feel like a phone call, not a walkie-talkie:

```typescript
// useVoice.ts — always-on listening with VAD

interface UseVoiceOptions {
  onTranscript: (text: string, isFinal: boolean) => void;
  onSpeakingChange: (isSpeaking: boolean) => void;
  enabled: boolean;
}

export function useVoice({ onTranscript, onSpeakingChange, enabled }: UseVoiceOptions) {
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    if (!enabled || isMuted) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;          // ALWAYS listening
    recognition.interimResults = true;      // Show partial results for responsiveness
    recognition.lang = 'en-US';
    recognition.maxAlternatives = 1;

    // Accumulate interim results to handle multi-sentence input
    let interimBuffer = '';
    let finalBuffer = '';
    let silenceTimer: NodeJS.Timeout | null = null;

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let interim = '';
      let final = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          final += transcript;
        } else {
          interim += transcript;
        }
      }

      if (final) {
        finalBuffer += ' ' + final;
        onTranscript(final.trim(), false); // show it, but don't send yet

        // Reset silence timer — wait for user to finish ALL their thoughts
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => {
          // 1.5 seconds of silence after final result = user is done talking
          if (finalBuffer.trim()) {
            onTranscript(finalBuffer.trim(), true); // NOW send the complete message
            finalBuffer = '';
          }
        }, 1500);
      }

      if (interim) {
        interimBuffer = interim;
        onSpeakingChange(true); // user is actively speaking
      }
    };

    recognition.onend = () => {
      // Auto-restart — browser sometimes kills continuous recognition
      if (enabled && !isMuted) {
        try {
          recognition.start();
        } catch (e) {
          // Already started, ignore
        }
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (event.error === 'no-speech') {
        // Normal — just means silence. Don't treat as error.
        return;
      }
      console.warn('[Voice] Recognition error:', event.error);
      // Auto-restart on recoverable errors
      if (['network', 'aborted'].includes(event.error)) {
        setTimeout(() => {
          if (enabled && !isMuted) recognition.start();
        }, 500);
      }
    };

    recognition.start();
    setIsListening(true);
    recognitionRef.current = recognition;

    return () => {
      recognition.stop();
      setIsListening(false);
      if (silenceTimer) clearTimeout(silenceTimer);
    };
  }, [enabled, isMuted]);

  return {
    isListening: isListening && !isMuted,
    isMuted,
    toggleMute: () => setIsMuted(prev => !prev),
  };
}
```

**Key behaviors:**
1. **Always-on:** `continuous = true`, auto-restarts on `onend`.
2. **Message consolidation:** Buffers final results and waits 1.5s of silence
   before sending the complete message. This fixes the "two voice messages get
   fragmented responses" bug — both sentences get combined into one payload.
3. **No button press:** User just talks. A small mute toggle is available but
   not the primary interaction.
4. **Speaking indicator:** `onSpeakingChange(true)` when interim results come in,
   so the UI can show the user is talking (and the AI should wait).

### 10D) Side Panel UI — Call-Like Visual Design

Replace the chat-with-microphone-button UI with a call-like interface:

```
┌─────────────────────────────────────┐
│  Interview Trainer    ⏱ 12:34  [━]  │  ← timer + mute toggle
├─────────────────────────────────────┤
│                                     │
│  ┌─ Transcript ───────────────────┐ │
│  │ You: I'm thinking of using a   │ │
│  │ hash map to store complements  │ │
│  │                                │ │
│  │ Alex: Solid. Go ahead.        │ │  ← scrollable transcript
│  │                                │ │
│  │ You: So I'll iterate through  │ │
│  │ the array and for each...      │ │
│  └────────────────────────────────┘ │
│                                     │
│         ┌──────────────┐            │
│         │  🟢 Listening │            │  ← status indicator, not a button
│         └──────────────┘            │
│                                     │
│     "Just talk — I'm listening"     │  ← hint text on first use only
│                                     │
│  [🔇 Mute]              [End ✕]    │  ← small utility buttons at bottom
└─────────────────────────────────────┘
```

**UI rules:**
- NO microphone button to press. The green "Listening" indicator is passive — it
  just shows state, not an action.
- Transcript scrolls automatically. Newest at bottom.
- User's speech appears in real-time as interim results (greyed out until final).
- AI responses appear as they stream in.
- Timer is always visible at top.
- Mute and End buttons are small and at the bottom — not prominent.
- On first session only, show a hint "Just talk — I'm listening" that fades after
  5 seconds.

### 10E) Interrupt Handling — Let the User Cut Off the AI

If the user starts speaking while the AI is still talking:

1. **Stop AI audio playback immediately.** Don't let the AI finish its sentence.
2. **Don't send the partial AI response as a transcript entry.** Mark it as interrupted.
3. **Process the user's speech normally.** The AI should respond to what the user
   said, acknowledging the interruption naturally.

This is how real human conversations work — if you start talking over someone,
they stop and listen.

```typescript
// In the AI audio playback handler:
recognition.onresult = (event) => {
  // If AI is currently speaking and user starts talking...
  if (aiAudioPlaying) {
    stopAIAudio(); // immediately cut the AI off
    // The user's speech will be processed normally
  }
  // ... rest of handler
};
```

In the system prompt, add:
```
INTERRUPTIONS:
- If the candidate interrupts you, stop immediately and listen.
- Do not repeat what you were saying. Just respond to what they said.
- This is normal in real conversations. Do not acknowledge the interruption
  ("Sorry, go ahead") — just seamlessly respond to their new input.
```

---

## FIX 11: NICE-TO-HAVE — Backchanneling (AI Makes Listening Sounds)

### What This Is
In real conversations, listeners make small sounds — "mm-hm", "right", "yeah" —
to signal they're paying attention. These are called backchannels. They don't
interrupt the speaker or take a turn; they're purely acknowledgment signals.

ElevenLabs doesn't have a native backchannel feature, but you can approximate it:

### Approach: Low-Priority Acknowledgment Via System Prompt

Add to system prompt:
```
BACKCHANNELING:
- When the candidate is explaining something at length (3+ sentences in a row),
  you may occasionally make a very brief acknowledgment sound at a natural pause.
- Use ONLY: "Mm-hm." / "Right." / "Okay." / "Got it."
- These are NOT turns. Do not follow them with a question or comment.
- Use these sparingly — at most once per 30 seconds of candidate talking.
- If you're unsure whether to backchannel, DON'T. Silence is always fine.
```

**Note:** This is imperfect with current voice AI technology because any response
from the AI takes a turn. True backchanneling (overlay audio that doesn't interrupt
the speaker's turn) isn't supported in standard voice agent architectures yet.
For MVP, silent listening during coding is more natural than forced backchannels.

---

## SUMMARY OF ADDITIONS

| # | Fix | Priority | Where |
|---|-----|----------|-------|
| 9 | Auto-detect problem without refresh | P0 | service-worker.ts, inject.ts, App.tsx, manifest.json |
| 10A | ElevenLabs config for natural conversation | P1 | ElevenLabs dashboard / agent config |
| 10B | System prompt for human speech patterns | P1 | Interviewer system prompt |
| 10C | Always-on VAD voice with message consolidation | P1 | useVoice.ts hook |
| 10D | Call-like UI (no mic button) | P1 | Interview.tsx side panel |
| 10E | Interrupt handling | P1 | Voice + audio playback logic |
| 11 | Backchanneling (listening sounds) | P3 | System prompt only |

---

## ELEVENLABS QUICK-REFERENCE SETTINGS

Copy these into your ElevenLabs agent dashboard:

```
Model: claude-sonnet-4-20250514
Voice: Daniel (or any calm male) / Sarah (or any calm female)
TTS Model: eleven_v3_conversational
Speed: 1.12
Stability: 0.5
Similarity Boost: 0.8
Optimize Streaming Latency: 3
Turn Eagerness: patient
Turn Timeout: 25 seconds
Silence Timeout: 60 seconds
Interruptions: ENABLED
Max Duration: 1860 seconds (31 min buffer)
Expressive Mode: ON
Max Response Tokens: 150
```
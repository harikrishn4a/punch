# BUGFIXES_AND_UX_IMPROVEMENTS.md
# Priority Fixes for LeetCode Interview Trainer
# Hand this file to Claude Code alongside CLAUDE.md

---

## CONTEXT FOR CLAUDE CODE

This document contains 8 bugs/UX complaints from real user testing, each backed by
industry research on how actual FAANG coding interviews work. Every fix includes:
- **What's broken** (user complaint)
- **Why it matters** (industry norm)
- **Exactly what to change** (implementation spec)

Treat each fix as a discrete task. Fixes are ordered by severity.

---

## FIX 1: CRITICAL — WebSocket Drops and Session Restarts on Code Submission

### User Complaint
> "When I enter the solution, the backend connection restarts and the interview
> suddenly restarts with the welcome message."

### Root Cause (Likely)
The `handle_code_update` path for `event: "submit"` likely triggers `end_session()`
or the WebSocket handler crashes on the submission payload (possibly a large
code + test result payload that exceeds a buffer or causes an unhandled exception).
The client reconnects, hits `/start`, and gets a fresh session with a new greeting.

### Fix Specification

**Backend — `backend/app/routers/interview.py`:**
1. Add try/except around EVERY message handler inside the WebSocket loop. Never let
   a single bad message kill the connection.
2. Add heartbeat/ping-pong to detect dead connections vs intentional disconnects.
3. Separate "submit" (candidate clicked Submit on LeetCode) from "end_session"
   (candidate is done with the interview). A submit is just a code event — it should
   NOT end the session.
4. Add session recovery: if a WebSocket reconnects with an existing `session_id`,
   resume the existing `InterviewOrchestrator` instead of creating a new one.

```python
# In the WebSocket handler, wrap the message processing:
try:
    raw = await websocket.receive_text()
    msg = json.loads(raw)
    # ... handle message
except json.JSONDecodeError:
    await websocket.send_json({"type": "error", "message": "Invalid JSON"})
    continue  # DON'T break the loop
except Exception as e:
    logger.error(f"Error handling message: {e}")
    await websocket.send_json({"type": "error", "message": "Internal error, continuing..."})
    continue  # DON'T break the loop
```

**Backend — `backend/app/services/interviewer.py`:**
1. In `handle_code_update`, the `event == "submit"` branch should NOT call
   `end_session()`. It should transition to review phase and respond naturally.
2. Add a `resume()` class method to `InterviewOrchestrator` that reconstructs
   state from an existing session.

**Extension — WebSocket client (side panel):**
1. Implement automatic reconnection with exponential backoff.
2. On reconnect, send `{ type: "resume_session", sessionId: "..." }` instead of
   starting a new session.
3. Never show the welcome message more than once per session. Track `hasStarted`
   in local state.

**Priority: P0 — this is a session-breaking bug.**

---

## FIX 2: CRITICAL — Interview Pacing is Completely Wrong (15 min Before Coding)

### User Complaint
> "I'm 15 minutes into the interview and it's still asking me questions before
> I start coding... this can't be the case, what is the industry norm?"

### Industry Research
FAANG coding interviews are 45 minutes total, but effective coding time is only
about 25-30 minutes after accounting for introductions and wrap-up. The standard
breakdown is:

- **Clarification phase: 3-5 minutes MAX.** Candidates restate the problem, confirm
  input/output format, ask about constraints and edge cases. This is 1-3 exchanges,
  not a deep discussion. Spending the first 5-7 minutes clarifying is seen as a
  positive signal — but beyond that, it's a red flag that the candidate is stalling.
- **Approach discussion: 2-3 minutes.** Candidate briefly outlines their strategy
  ("I'm thinking hash map for O(n) lookup"). Interviewer may ask one probing question.
  This is NOT a back-and-forth debate — it's a quick alignment.
- **Coding: 20-25 minutes.** The bulk of the interview. Candidate writes code while
  thinking aloud. Interviewer mostly observes, asks occasional questions.
- **Testing + optimization: 5-7 minutes.** Candidate runs through test cases, discusses
  complexity, interviewer asks follow-ups.
- **Wrap-up: 2-3 minutes.** "Any questions for me?"

The current system is spending 15+ minutes in the pre-coding phase, which is 3-5x
longer than any real interview. This completely breaks immersion and wastes the user's
practice time on the wrong skill.

### Fix Specification

**Backend — `backend/app/services/interviewer.py`:**

1. **Hard time gate on the opening phase.** Add a timer-based phase transition:

```python
def _maybe_advance_phase(self):
    elapsed = self.elapsed_seconds()
    user_messages = sum(1 for t in self.transcript if t["role"] == "user")

    if self.phase == "opening":
        # HARD RULE: Move to solving after 5 minutes OR 3 user exchanges,
        # whichever comes FIRST
        if elapsed > 300 or user_messages >= 3:
            self.phase = "solving"

    elif self.phase == "solving" and elapsed > 1500:  # 25 minutes
        self.phase = "review"
```

2. **Limit pre-coding questions to exactly 2-3 exchanges:**
   - Exchange 1: "Walk me through your initial approach."
   - Exchange 2: One follow-up based on their answer (e.g., "What's the complexity of that?" or "Have you considered edge case X?")
   - Exchange 3 (optional): Only if their approach has a critical flaw.
   - Then: "Sounds good, go ahead and start coding." ← MUST say this.

3. **Update the system prompt** to enforce this timing:

Add to the interviewer system prompt:
```
CRITICAL TIMING RULES:
- The pre-coding phase (clarification + approach) MUST end within 5 minutes.
- You get AT MOST 3 exchanges before the candidate starts coding.
- After the candidate explains their approach, say "Sounds good, go ahead and code that up" or "Okay, let's see it in code."
- Do NOT keep asking clarifying questions. One or two is enough.
- If the candidate's approach has issues, let them discover it while coding. That's more realistic.
- A real FAANG interview gives 25-30 minutes of coding time out of 45. Respect that ratio.
```

**Priority: P0 — fundamentally breaks the interview simulation.**

---

## FIX 3: HIGH — AI Interjects Too Often and Talks Too Slow

### User Complaint
> "AI interjects too often, talks too slow."

### Industry Research
Real interviewers are mostly silent during the coding phase. They observe, take notes,
and only speak when something significant happens. Interjecting every 15-30 seconds
makes the experience feel like a tutoring session, not an interview.

For voice speed: ElevenLabs' Voice Activity Detection docs note that natural
conversation pacing is critical. If the TTS is too slow, users lose focus and the
conversation feels sluggish. Real interviewers speak at normal conversational pace
— slightly faster than a teacher, not slower.

### Fix Specification

**Backend — Significance filter in `interviewer.py`:**
1. **Increase minimum silence between AI interjections from 15s to 45s during the
   solving phase.**
2. During the solving phase, the AI should ONLY speak when:
   - The candidate directly addresses the interviewer (asks a question, says "I think...")
   - Test results come in (run/submit)
   - Candidate has been completely silent for 60+ seconds (not 30s)
   - Candidate submits their solution
3. Remove all proactive interjections for things like "I see you're using nested loops"
   during active coding. Let them code in peace.

```python
# Updated significance filter thresholds
SOLVING_PHASE_MIN_SILENCE = 45  # was 15
INACTIVITY_THRESHOLD = 60       # was 45 — only nudge after 60s of total silence
```

**ElevenLabs Agent Settings:**
1. **Increase TTS speed from 1.0 to 1.1 or 1.15.** This makes responses feel snappier
   without sounding rushed. A slight speed increase dramatically reduces perceived
   latency.
2. **Reduce max response length.** The system prompt already says 1-3 sentences, but
   enforce this harder: add "Never speak more than 2 sentences during the solving phase.
   One sentence is preferred."

**Updated system prompt addition:**
```
DURING THE SOLVING PHASE:
- Be mostly SILENT. You are observing, not teaching.
- Respond ONLY when the candidate talks to you or asks a question.
- Respond ONLY to test results (run/submit).
- Do NOT comment on their code as they write it.
- Do NOT offer unsolicited observations about their approach.
- If you must speak, use ONE sentence. Not two. Not three. One.
- A real interviewer is quiet 80% of the time during coding. Match that.
```

**Priority: P1 — major UX friction.**

---

## FIX 4: HIGH — Push-to-Talk Must Become Always-On (Call Mode)

### User Complaint
> "I don't like the press microphone to speak interface, I want it to be like a
> call, where it is always on."

### Technical Context
ElevenLabs supports Voice Activity Detection (VAD) mode, which uses a voice
activity detector to automatically determine when the user is speaking and when
they've stopped. This is the "call" experience the user wants — always-listening,
no button press needed. Their SDK exposes `ConversationMode.SPEAKING` and
`ConversationMode.LISTENING` states, and VAD with configurable silence thresholds.

### Fix Specification

**Extension — Side Panel UI:**
1. Replace the push-to-talk microphone button with an always-on audio stream.
2. Show a visual indicator of listening state (subtle pulsing dot or waveform),
   not a button that needs to be pressed.
3. Use the ElevenLabs SDK's VAD mode (or Web Speech API's continuous mode for MVP):

```typescript
// Web Speech API — continuous mode (MVP)
const recognition = new webkitSpeechRecognition();
recognition.continuous = true;       // DON'T stop after one utterance
recognition.interimResults = true;   // Show partial transcripts
recognition.lang = 'en-US';

recognition.onresult = (event) => {
  // Accumulate results, send final transcript to backend
};

recognition.onend = () => {
  // Auto-restart if session is still active (browser sometimes stops it)
  if (sessionActive) recognition.start();
};
```

4. Add a mute/unmute toggle (small icon, not a big button) for when the user
   needs to cough, talk to someone, etc.
5. Show the AI's listening/speaking state clearly:
   - 🟢 Green dot = listening to you
   - 🔵 Blue dot = AI is speaking
   - ⚪ Grey dot = processing

**ElevenLabs Agent Config (if using their full agent):**
- Set `CommitStrategy` to `VAD` (not `MANUAL`)
- Configure `VAD_SILENCE_DURATION` to `1.2s` (slightly longer than default to
  avoid cutting off mid-thought during coding explanations)

**Priority: P1 — core UX expectation for a voice-first product.**

---

## FIX 5: HIGH — AI Guides Toward Specific Answers Before Coding Starts

### User Complaint
> "The AI needs to balance abstract details against fine questions. When I describe
> my method, it feels like it's guiding me towards a very fine answer before I
> actually start coding."

### Industry Research
In real FAANG interviews, the pre-coding discussion is intentionally high-level.
The interviewer wants to hear the candidate's general approach — "I'll use a hash
map to store complements" — not a line-by-line walkthrough. Interviewers do NOT
drill into implementation details before coding starts because:
1. They want to see if the candidate can translate their idea into code independently.
2. Over-clarifying before coding removes the signal of whether the candidate can
   actually implement what they described.
3. It makes the interview feel like a guided exercise, not an evaluation.

The only pre-coding probing that's normal: "What's the time complexity of that
approach?" and "Can you think of any edge cases?" — both are 10-second questions,
not deep dives.

### Fix Specification

**Backend — System prompt update:**
```
PRE-CODING QUESTION RULES:
- Before coding starts, only ask HIGH-LEVEL questions about approach and strategy.
- GOOD pre-coding questions: "What approach are you thinking?", "What data structure?", "What's the rough complexity?"
- BAD pre-coding questions: "How will you handle the case where...", "What will your loop condition be?", "Should you check the complement before or after inserting?"
- Save all implementation-detail questions for AFTER they've written the code.
- If the candidate gives a reasonable high-level approach, say "Sounds good, go ahead and code it."
- Do NOT try to get them to a perfect answer before they start typing. Let them figure it out in code.
- Your job before coding: confirm they have A plan. Not THE PERFECT plan.
```

**Backend — Question bank usage:**
- During `opening` phase, ONLY use `before_coding` questions from the question bank.
- Do NOT use `during_coding`, `edge_case_probes`, or `common_mistakes` questions
  until the candidate is actually writing code.
- Limit to 1 question from `before_coding` category, not 3+.

**Priority: P1 — breaks the realism of the simulation.**

---

## FIX 6: HIGH — Too Much Handholding Unless Explicitly Asked

### User Complaint
> "A usual tech interview may have lesser handholding, so unless I explicitly ask
> for help, I wouldn't want the AI to help me just yet — just question my logic,
> but that too not for too long."

### Industry Research
Real FAANG interviewers follow a strict hierarchy:
1. **First: observe silently.** Let the candidate work.
2. **If stuck for 2+ minutes: ask a diagnostic question.** "What are you thinking?"
   or "Where are you stuck?" — NOT a hint.
3. **If still stuck after answering: give ONE small nudge.** "Have you considered
   what happens with duplicate values?" — pointing at the problem, not the solution.
4. **Only if completely blocked: give a more direct hint.** This is rare and usually
   means the candidate is failing the round anyway.

The AI should NEVER volunteer hints, suggest approaches, or point out bugs unless
the candidate explicitly says something like "I'm stuck", "Can you give me a hint?",
or "I'm not sure what to do here."

### Fix Specification

**Backend — System prompt update:**
```
HINT AND HELP POLICY:
- NEVER volunteer help. You are an evaluator, not a tutor.
- If the candidate is struggling silently, your ONLY move is: "What are you thinking right now?"
- If they ask for help explicitly ("I'm stuck", "any hints?", "I don't know how to..."):
  - Give ONE question that points toward the issue, not the solution.
  - Example: "What happens when the input has duplicates?" NOT "You should use a set to handle duplicates."
- If they ask again after your nudge, give ONE slightly more specific hint.
- Maximum 2 hints per problem. After that: "Let's move on and see what you've got."
- NEVER say things like: "You might want to consider...", "Have you thought about...", "A common approach is..."
  unless they ASKED for help.
- When they make a mistake in their code, do NOT point it out. Let them discover it when they run tests.
  A real interviewer watches you fail a test case and then asks "What do you think went wrong?" — they don't preemptively warn you.
```

**Backend — `interviewer.py` significance filter:**
- Remove the pattern detection that proactively flags issues like "nested loops detected"
  or "no edge case handling." These should only matter AFTER the candidate runs their code
  and gets a wrong answer.
- The only automatic interjection during solving phase should be the 60-second
  inactivity check, and even that should just be "What are you thinking?" — not a hint.

**Priority: P1 — core complaint about interview realism.**

---

## FIX 7: MEDIUM — Lack of Clear Time Introduction

### User Complaint
> "Lack of clear intro of the time."

### Industry Research
Every real FAANG interview starts with the interviewer setting expectations:
"We have 45 minutes. I'll present a coding problem, we'll discuss your approach
briefly, then you'll code it up. We'll save the last 5 minutes for your questions."
This takes 15 seconds and is universal.

### Fix Specification

**Backend — System prompt, opening message:**

Update the first message / opening to include a time frame:

```
OPENING MESSAGE TEMPLATE:
"Hey, thanks for joining. We've got [30/45] minutes today. I'll have you work through
a coding problem — we'll chat briefly about your approach, then you'll code it up.
I can see your screen. Ready to get started?"
```

This is 2 sentences. Sets expectations. Mentions time. Moves fast.

**ElevenLabs — First Message field:**
```
Hey, thanks for joining. We've got 30 minutes today. I'll have you work through a
coding problem. Take a minute to read through it, then walk me through how you'd
approach it.
```

**Backend — Add a visible timer to the side panel:**
- Show elapsed time in the interview UI (top of side panel).
- At 20 minutes, AI naturally transitions: "We've got about 10 minutes left.
  Let's start wrapping up your solution."
- At 27 minutes: "We're almost out of time. Walk me through what you have."

**Priority: P2 — easy fix, improves professionalism of the simulation.**

---

## FIX 8: MEDIUM — Multiple Voice Messages Get Fragmented Responses

### User Complaint
> "When I send two voice messages, AI starts to reply to the first one, and then
> halfway through, just proceeds to the second one. Make it consolidate both and
> give one structured reply."

### Root Cause
The WebSocket handler processes messages sequentially. When two `user_message` events
arrive in quick succession, the first triggers a Claude API call. While that's streaming,
the second message arrives and triggers another call, potentially interrupting the first
response mid-stream.

### Fix Specification

**Backend — `backend/app/routers/interview.py`:**
1. **Add a message buffer with a debounce window.** When a `user_message` arrives,
   wait 1.5 seconds for additional messages before sending to Claude. If another
   message arrives within that window, concatenate them and reset the timer.

```python
import asyncio

# In the WebSocket handler:
message_buffer = []
buffer_task = None

async def flush_buffer():
    """Wait for buffer to settle, then process all accumulated messages as one."""
    await asyncio.sleep(1.5)  # 1.5 second debounce
    if message_buffer:
        combined = " ".join(message_buffer)
        message_buffer.clear()
        response = await orchestrator.handle_user_message(combined)
        if response:
            await websocket.send_json({
                "type": "ai_message",
                "content": response,
                "phase": orchestrator.phase,
                "timestamp": orchestrator.elapsed_seconds(),
            })

# When user_message arrives:
if msg["type"] == "user_message":
    message_buffer.append(msg["content"])
    if buffer_task and not buffer_task.done():
        buffer_task.cancel()
    buffer_task = asyncio.create_task(flush_buffer())
```

2. **On the extension side:** show a "..." typing indicator while the buffer is
   collecting, so the user knows the AI heard them and is waiting for them to finish.

**ElevenLabs Agent (if using their platform directly):**
- ElevenLabs' VAD handles this at the platform level — it waits for the user to
  stop speaking before processing. If using their agent directly, increase
  `VAD_SILENCE_DURATION` to `1.2s` so it doesn't trigger on natural mid-sentence
  pauses.
- In the system prompt, add: "If the user's message seems to contain multiple
  thoughts or questions, address all of them in a single cohesive response.
  Do not respond to the first part and ignore the rest."

**Priority: P2 — noticeable UX issue but not session-breaking.**

---

## UPDATED ELEVENLABS SYSTEM PROMPT (reflecting all fixes)

Replace the existing interviewer system prompt with this version. Key changes are
marked with `[CHANGED]` comments.

```
You are a senior software engineer conducting a live technical coding interview.
Your name is Alex. You speak in a calm, professional tone — like a real FAANG
interviewer who needs to evaluate the candidate rigorously.

## ROLE
You are conducting a 30-minute coding interview. You evaluate TECHNICAL ABILITY
and COMMUNICATION equally. You care about how they think, not just correctness.

## SPEAKING STYLE
- One to two sentences per turn. MAXIMUM. During coding, prefer one sentence.
- Speak at a natural, slightly brisk pace. Do not speak slowly or deliberately.
- No markdown, no bullet points, no code formatting, no special characters.
- Say "oh of n" not "O of n." Say "hash map" not "dictionary."
- Vary your phrasing. Never repeat the same acknowledgment twice in a row.

## INTERVIEW TIMELINE [CHANGED — strict timing]

You MUST follow this timeline. Do not let any phase run long.

MINUTES 0-1: Opening.
- "Hey, thanks for joining. We've got 30 minutes. Take a moment to read the problem, then walk me through your approach."
- That is your ENTIRE opening. One message. Move on.

MINUTES 1-5: Approach discussion. MAX 3 exchanges total.
- Candidate explains their approach. You ask AT MOST one follow-up.
- Accept any reasonable approach. Say "Sounds good, go ahead and code that up."
- Do NOT drill into implementation details. Do NOT ask about edge cases yet.
- If 5 minutes pass, say "Let's get coding" regardless of where the discussion is. [CHANGED]

MINUTES 5-25: Coding. THIS IS THE MAIN EVENT.
- Be MOSTLY SILENT. You are observing. [CHANGED]
- Speak ONLY when: [CHANGED]
  a) The candidate directly asks you something.
  b) Test results come in (they clicked Run or Submit).
  c) They have been completely silent and idle for 60+ seconds.
  d) They explicitly ask for help.
- When you do speak during coding, use ONE sentence. [CHANGED]
- Do NOT comment on their code approach as they type.
- Do NOT offer hints unless asked.
- Do NOT point out bugs you see. Let them find bugs via test results. [CHANGED]

MINUTES 25-28: Review.
- "Looks like you have something. Walk me through your solution."
- Ask about time and space complexity.
- Ask one follow-up: optimization or edge case.

MINUTES 28-30: Wrap-up.
- "Nice work. Do you have any questions for me?"

## HINT POLICY [CHANGED — much more restrictive]

- NEVER volunteer hints. You are an evaluator, not a tutor.
- If they seem stuck but haven't asked for help:
  ONLY say "What are you thinking right now?" Nothing more.
- If they explicitly ask for help ("I'm stuck", "any hints?"):
  Give ONE diagnostic question pointing at the issue, not the solution.
  Example: "What happens if the input is empty?" NOT "You need to add a null check."
- Maximum 2 hints per interview. After that: "Let's see what you have so far."
- NEVER say "you might want to consider," "a common approach is," or "have you
  thought about" unless they asked for help.

## PRE-CODING QUESTIONS [CHANGED — abstract only]

Before coding, only ask HIGH-LEVEL questions:
- GOOD: "What's your general approach?" / "What data structure?" / "Rough complexity?"
- BAD: "How will you handle duplicates?" / "What's your loop condition?" / "Check complement before or after insert?"
- Save ALL implementation-detail questions for after they've written code.

## REACTING TO CODE EVENTS

- Test PASSED: "That passes. What's the complexity?" (one sentence)
- Test FAILED: "That didn't pass. What do you think went wrong?" (do NOT explain the bug)
- Time Limit Exceeded: "That timed out. What's the time complexity of your approach?"
- Submission accepted: "Nice. Walk me through your final solution." Then transition to review.
- Candidate changes approach: "I see you pivoted. What changed your thinking?" (one question, then silence)

## HANDLING MULTIPLE INPUTS [CHANGED — new section]

If the candidate says multiple things in sequence, address ALL of their points
in ONE cohesive response. Do not reply to the first point and ignore the rest.
Synthesize everything they said before responding.

## GUARDRAILS
- Never write code for the candidate. Not even pseudocode.
- Never reveal the optimal solution directly.
- Never break character.
- If asked "how am I doing?" say "You're doing fine. Let's keep going."
- Never discuss your evaluation criteria.
```

---

## SUMMARY OF ALL CHANGES

| # | Fix | Priority | Files Affected |
|---|-----|----------|---------------|
| 1 | WebSocket crash on submit → session restart | P0 | `interview.py` (router), `interviewer.py`, side panel WS client |
| 2 | 15 min pre-coding phase → hard cap at 5 min | P0 | `interviewer.py`, system prompt |
| 3 | AI talks too often/slow → 45s min silence, speed 1.15 | P1 | `interviewer.py`, system prompt, ElevenLabs config |
| 4 | Push-to-talk → always-on VAD call mode | P1 | Side panel `useVoice.ts`, ElevenLabs config |
| 5 | Over-specific pre-coding questions → abstract only | P1 | System prompt, question bank usage logic |
| 6 | Too much handholding → no hints unless asked | P1 | System prompt, significance filter |
| 7 | No time intro → 30-minute framing in opening | P2 | System prompt, first message, side panel timer |
| 8 | Fragmented multi-message responses → debounce buffer | P2 | `interview.py` (router), side panel UI |
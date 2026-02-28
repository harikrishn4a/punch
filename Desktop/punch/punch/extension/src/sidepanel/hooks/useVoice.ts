import { useState, useEffect, useRef, useCallback } from 'react';

// ---- Web Speech API types ----------------------------------------
interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList;
  resultIndex: number;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message: string;
}

interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}
// -----------------------------------------------------------------

interface UseVoiceOptions {
  onTranscript?: (transcript: string, isFinal: boolean) => void;
  onError?: (error: string) => void;
  enabled?: boolean;
}

export function useVoice({ onTranscript, onError, enabled = true }: UseVoiceOptions = {}) {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [supported, setSupported] = useState(true);
  const [pendingText, setPendingText] = useState(''); // accumulated but not yet sent

  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  // Refs so callbacks inside closures always see latest values
  const enabledRef = useRef(enabled);
  const mutedRef = useRef(muted);
  const speakingRef = useRef(false);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);

  // Shared finalBuffer + timer so flushNow() can access them
  const finalBufferRef = useRef('');
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { onTranscriptRef.current = onTranscript; }, [onTranscript]);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);
  useEffect(() => { enabledRef.current = enabled; }, [enabled]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);

  // ---- Stop AI audio ------------------------------------------------
  const stopSpeaking = useCallback(() => {
    sourceRef.current?.stop();
    sourceRef.current = null;
    speakingRef.current = false;
    setSpeaking(false);
  }, []);

  // ---- Flush accumulated text immediately (manual send button) ------
  const flushNow = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    const text = finalBufferRef.current.trim();
    if (text) {
      finalBufferRef.current = '';
      setPendingText('');
      onTranscriptRef.current?.(text, true);
    }
  }, []);

  // ---- Pause/resume recognition around AI speech --------------------
  // We use refs so playAudio (defined later) can call these without stale closures
  const pauseRecognitionRef = useRef<(() => void) | null>(null);
  const resumeRecognitionRef = useRef<(() => void) | null>(null);

  // ---- Always-on speech recognition ---------------------------------
  useEffect(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setSupported(false);
      return;
    }

    let restarting = false;
    let pausedForAI = false;

    function startRecognition() {
      if (!enabledRef.current || mutedRef.current || restarting || pausedForAI) return;

      const r = new SR() as SpeechRecognition;
      recognitionRef.current = r;

      r.continuous = true;
      r.interimResults = true;
      r.lang = 'en-US';

      r.onstart = () => setListening(true);

      r.onresult = (event: SpeechRecognitionEvent) => {
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalBufferRef.current += (finalBufferRef.current ? ' ' : '') + transcript;
            setPendingText(finalBufferRef.current);
            onTranscriptRef.current?.(finalBufferRef.current, false);

            // Reset silence timer — 1.5s after last final chunk auto-sends
            if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = setTimeout(() => {
              const text = finalBufferRef.current.trim();
              if (text) {
                finalBufferRef.current = '';
                setPendingText('');
                onTranscriptRef.current?.(text, true);
              }
            }, 1500);
          } else {
            interimText += transcript;
          }
        }

        if (interimText) {
          const display = finalBufferRef.current
            ? `${finalBufferRef.current} ${interimText}`
            : interimText;
          onTranscriptRef.current?.(display, false);
        }
      };

      r.onerror = (event: SpeechRecognitionErrorEvent) => {
        if (event.error === 'no-speech' || event.error === 'aborted') return;
        console.warn('[STT] error:', event.error);
        if (event.error !== 'not-allowed') {
          onErrorRef.current?.(event.error);
        }
      };

      r.onend = () => {
        setListening(false);
        // Auto-restart ONLY if not paused for AI and still enabled
        if (enabledRef.current && !mutedRef.current && !pausedForAI) {
          restarting = true;
          setTimeout(() => {
            restarting = false;
            startRecognition();
          }, 300);
        }
      };

      try {
        r.start();
      } catch (e) {
        console.warn('[STT] start error:', e);
      }
    }

    // Expose pause/resume so playAudio can mute mic during AI speech
    pauseRecognitionRef.current = () => {
      pausedForAI = true;
      // Discard any partial buffer — it may contain AI audio echo
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      finalBufferRef.current = '';
      setPendingText('');
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setListening(false);
    };

    resumeRecognitionRef.current = () => {
      pausedForAI = false;
      // Small delay so the last echoes of AI audio don't get captured
      setTimeout(() => startRecognition(), 400);
    };

    if (enabled && !muted) {
      startRecognition();
    }

    return () => {
      restarting = true;
      pausedForAI = true;
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setListening(false);
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
  }, [enabled, muted]);

  const toggleMute = useCallback(() => {
    setMuted(prev => {
      const next = !prev;
      if (next) {
        recognitionRef.current?.abort();
      }
      return next;
    });
  }, []);

  // ---- ElevenLabs audio playback ------------------------------------
  const playAudio = useCallback(async (base64Mp3: string) => {
    // Stop mic BEFORE playing so AI voice isn't captured as input
    pauseRecognitionRef.current?.();

    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioContext();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') await ctx.resume();

      const binary = atob(base64Mp3);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));

      sourceRef.current?.stop();

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      source.onended = () => {
        speakingRef.current = false;
        setSpeaking(false);
        // Resume mic AFTER AI finishes speaking
        resumeRecognitionRef.current?.();
      };
      source.start();
      sourceRef.current = source;
      speakingRef.current = true;
      setSpeaking(true);
    } catch (e) {
      console.error('[TTS] playback error:', e);
      speakingRef.current = false;
      setSpeaking(false);
      // Resume mic even on error
      resumeRecognitionRef.current?.();
    }
  }, []);

  const warmUpAudio = useCallback(() => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioContext();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
  }, []);

  return {
    listening,
    speaking,
    muted,
    supported,
    pendingText,
    toggleMute,
    flushNow,
    playAudio,
    stopSpeaking,
    warmUpAudio,
  };
}

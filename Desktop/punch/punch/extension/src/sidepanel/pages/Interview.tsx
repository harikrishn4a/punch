import { useState, useCallback, useEffect, useRef } from 'react';
import type { ProblemContext } from '../lib/types';
import { useInterview } from '../hooks/useInterview';
import { useVoice } from '../hooks/useVoice';
import Transcript from '../components/Transcript';
import Timer from '../components/Timer';

interface Props {
  problem: ProblemContext;
  onEnd: () => void;
  onBack: () => void;
}

export default function Interview({ problem, onEnd, onBack }: Props) {
  const [currentCode] = useState('');
  const [language] = useState('javascript');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [startTime] = useState(Date.now());
  const [showHint, setShowHint] = useState(true);

  const playAudioRef = useRef<((b64: string) => void) | null>(null);

  // Hide the "just talk" hint after 5 seconds
  useEffect(() => {
    const t = setTimeout(() => setShowHint(false), 5000);
    return () => clearTimeout(t);
  }, []);

  const handleAIMessage = useCallback((content: string, audio?: string) => {
    if (audio && playAudioRef.current) {
      playAudioRef.current(audio);
    }
  }, []);

  const handleSessionEnded = useCallback(
    (_reportId: string) => onEnd(),
    [onEnd]
  );

  const handleError = useCallback((error: string) => {
    console.error('Interview error:', error);
    setErrorMessage(error);
    setTimeout(() => setErrorMessage(null), 5000);
  }, []);

  const {
    sessionId,
    phase,
    messages,
    connected,
    thinking,
    sendMessage,
    endSession,
  } = useInterview({
    problem,
    currentCode,
    language,
    onAIMessage: handleAIMessage,
    onSessionEnded: handleSessionEnded,
    onError: handleError,
  });

  // Accumulate speech, send after 1.5s silence (handled inside useVoice now)
  const handleTranscript = useCallback(
    (transcript: string, isFinal: boolean) => {
      if (isFinal) {
        setInterimTranscript('');
        sendMessage(transcript);
      } else {
        setInterimTranscript(transcript);
      }
    },
    [sendMessage]
  );

  const {
    listening,
    speaking,
    muted,
    supported,
    pendingText,
    toggleMute,
    flushNow,
    playAudio,
    warmUpAudio,
  } = useVoice({
    onTranscript: handleTranscript,
    onError: handleError,
    enabled: connected,
  });

  // Keep ref in sync so handleAIMessage always has the latest playAudio
  playAudioRef.current = playAudio;

  // Warm up AudioContext as soon as interview mounts (user just clicked a button = gesture)
  useEffect(() => {
    warmUpAudio();
  }, [warmUpAudio]);

  const handleEndSession = useCallback(() => {
    if (window.confirm('End the interview session?')) {
      endSession();
    }
  }, [endSession]);

  // Status dot
  const statusDot = () => {
    if (!connected) return { color: 'bg-gray-500', label: 'Connecting...' };
    if (speaking) return { color: 'bg-blue-500 animate-pulse', label: 'Victoria is speaking' };
    if (thinking) return { color: 'bg-yellow-500 animate-pulse', label: 'Thinking...' };
    if (muted) return { color: 'bg-red-500', label: 'Muted' };
    if (listening) return { color: 'bg-green-500 animate-pulse', label: 'Listening' };
    return { color: 'bg-green-500', label: 'Listening' };
  };

  const { color: dotColor, label: dotLabel } = statusDot();

  const getPhaseBadgeColor = () => {
    switch (phase) {
      case 'opening': return 'bg-blue-900 text-blue-300';
      case 'solving': return 'bg-yellow-900 text-yellow-300';
      case 'review': return 'bg-purple-900 text-purple-300';
      case 'ended': return 'bg-gray-900 text-gray-300';
      default: return 'bg-gray-900 text-gray-300';
    }
  };

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="text-xs font-medium truncate text-gray-300">{problem.title}</h2>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className={`text-xs px-1.5 py-0.5 rounded-full ${
              problem.difficulty === 'Easy' ? 'bg-green-900 text-green-300' :
              problem.difficulty === 'Medium' ? 'bg-yellow-900 text-yellow-300' :
              'bg-red-900 text-red-300'
            }`}>{problem.difficulty}</span>
            <span className={`text-xs px-1.5 py-0.5 rounded-full ${getPhaseBadgeColor()}`}>
              {phase}
            </span>
          </div>
        </div>
        <Timer startTime={startTime} />
      </div>

      {/* Error banner */}
      {errorMessage && (
        <div className="bg-red-900/20 border border-red-800 rounded px-3 py-1.5">
          <p className="text-xs text-red-400">{errorMessage}</p>
        </div>
      )}

      {/* Transcript */}
      <div className="flex-1 min-h-0 border border-gray-800 rounded-lg p-3 bg-gray-900/50">
        <Transcript
          messages={messages}
          thinking={thinking}
          interimTranscript={interimTranscript}
        />
      </div>

      {/* Call-like status + controls */}
      <div className="flex flex-col items-center gap-2 py-3 border-t border-gray-800">
        {/* Status indicator */}
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${dotColor}`} />
          <span className="text-xs text-gray-400">{dotLabel}</span>
        </div>

        {/* "Just talk" hint */}
        {showHint && connected && !speaking && !pendingText && (
          <p className="text-xs text-gray-600 italic">Just talk — I'm listening</p>
        )}

        {/* Send button — appears when there's accumulated pending text */}
        {pendingText && (
          <button
            onClick={flushNow}
            className="w-full text-xs px-3 py-2 rounded bg-blue-600 hover:bg-blue-500 transition-colors font-medium"
          >
            Send ↵
          </button>
        )}

        {/* Utility buttons */}
        <div className="flex gap-2">
          <button
            onClick={onBack}
            className="text-xs px-3 py-1.5 rounded bg-gray-700 hover:bg-gray-600 transition-colors"
          >
            Back
          </button>
          <button
            onClick={toggleMute}
            className={`text-xs px-3 py-1.5 rounded transition-colors ${
              muted
                ? 'bg-red-700 hover:bg-red-600 text-white'
                : 'bg-gray-700 hover:bg-gray-600'
            }`}
          >
            {muted ? '🔇 Unmute' : '🎙 Mute'}
          </button>
          <button
            onClick={handleEndSession}
            disabled={!connected}
            className="text-xs px-3 py-1.5 rounded bg-red-700 hover:bg-red-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            End
          </button>
        </div>

        {/* Session ID debug */}
        {sessionId && (
          <div className="text-xs text-gray-700">
            {sessionId.substring(0, 8)}...
          </div>
        )}
      </div>
    </div>
  );
}

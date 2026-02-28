import { useState, useEffect, useRef, useCallback } from 'react';
import type { ProblemContext, InterviewPhase, TranscriptEntry, WSServerMessage } from '../lib/types';
import { startInterview as apiStartInterview, getWebSocketUrl } from '../lib/api';

interface UseInterviewOptions {
  problem: ProblemContext;
  currentCode: string;
  language: string;
  onAIMessage?: (content: string, audio?: string) => void;
  onSessionEnded?: (reportId: string) => void;
  onError?: (error: string) => void;
}

export function useInterview(options: UseInterviewOptions) {
  const { problem, currentCode, language, onAIMessage, onSessionEnded, onError } = options;

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [phase, setPhase] = useState<InterviewPhase>('opening');
  const [messages, setMessages] = useState<TranscriptEntry[]>([]);
  const [connected, setConnected] = useState(false);
  const [thinking, setThinking] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);

  // Initialize interview session
  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        // Start interview session via REST API
        const response = await apiStartInterview({
          title_slug: problem.titleSlug,
          problem_context: problem as any,
          current_code: currentCode,
          language: language,
        });

        if (!mounted) return;

        const newSessionId = response.session_id;
        setSessionId(newSessionId);

        // Connect to WebSocket
        const ws = new WebSocket(getWebSocketUrl(newSessionId));

        ws.onopen = () => {
          console.log('WebSocket connected');
          setConnected(true);
        };

        ws.onmessage = (event) => {
          try {
            const message: WSServerMessage = JSON.parse(event.data);
            handleServerMessage(message);
          } catch (error) {
            console.error('Failed to parse WebSocket message:', error);
            onError?.('Invalid message from server');
          }
        };

        ws.onerror = (error) => {
          console.error('WebSocket error:', error);
          onError?.('Connection error');
        };

        ws.onclose = () => {
          console.log('WebSocket closed');
          setConnected(false);
        };

        wsRef.current = ws;
      } catch (error) {
        console.error('Failed to start interview:', error);
        onError?.('Failed to start interview session');
      }
    }

    init();

    return () => {
      mounted = false;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [problem, currentCode, language, onError]);

  const handleServerMessage = useCallback((message: WSServerMessage) => {
    switch (message.type) {
      case 'connected':
        // Connection confirmed by server
        console.log('Server confirmed connection');
        break;

      case 'ai_message':
        setMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            content: message.content,
            timestamp: message.timestamp,
          },
        ]);
        setPhase(message.phase);
        setThinking(false);
        console.log('[useInterview] ai_message received, has audio:', !!message.audio, 'audio length:', message.audio?.length);
        onAIMessage?.(message.content, message.audio);
        break;

      case 'ai_thinking':
        setThinking(true);
        break;

      case 'session_ended':
        setThinking(false);
        setPhase('ended');
        onSessionEnded?.(message.reportId);
        break;

      case 'error':
        setThinking(false);
        onError?.(message.message);
        break;
    }
  }, [onAIMessage, onSessionEnded, onError]);

  const sendMessage = useCallback((content: string) => {
    if (!wsRef.current || !connected) {
      onError?.('Not connected to server');
      return;
    }

    // Add user message to transcript
    const timestamp = Date.now();
    setMessages((prev) => [
      ...prev,
      {
        role: 'user',
        content,
        timestamp,
      },
    ]);

    // Send to server
    wsRef.current.send(JSON.stringify({
      type: 'user_message',
      content,
      timestamp,
    }));
  }, [connected, onError]);

  const sendCodeUpdate = useCallback((code: string, event: string, testResult?: any) => {
    if (!wsRef.current || !connected) {
      return;
    }

    wsRef.current.send(JSON.stringify({
      type: 'code_update',
      code,
      language,
      event,
      testResult,
      timestamp: Date.now(),
    }));
  }, [connected, language]);

  const endSession = useCallback(() => {
    if (!wsRef.current || !connected) {
      onError?.('Not connected to server');
      return;
    }

    wsRef.current.send(JSON.stringify({
      type: 'end_session',
    }));
  }, [connected, onError]);

  return {
    sessionId,
    phase,
    messages,
    connected,
    thinking,
    sendMessage,
    sendCodeUpdate,
    endSession,
  };
}

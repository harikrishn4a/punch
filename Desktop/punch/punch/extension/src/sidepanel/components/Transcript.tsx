import { useEffect, useRef } from 'react';
import type { TranscriptEntry } from '../lib/types';

interface TranscriptProps {
  messages: TranscriptEntry[];
  thinking?: boolean;
  interimTranscript?: string;
}

export default function Transcript({ messages, thinking = false, interimTranscript }: TranscriptProps) {
  const endRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, thinking, interimTranscript]);

  const formatTimestamp = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  return (
    <div className="flex flex-col gap-3 h-full overflow-y-auto px-1">
      {messages.length === 0 && !thinking && !interimTranscript && (
        <div className="flex items-center justify-center h-full text-gray-500 text-xs">
          Conversation will appear here
        </div>
      )}

      {messages.map((message, index) => (
        <div
          key={index}
          className={`flex flex-col gap-1 ${
            message.role === 'user' ? 'items-end' : 'items-start'
          }`}
        >
          <div
            className={`
              max-w-[85%] rounded-lg px-3 py-2 text-sm
              ${
                message.role === 'user'
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-800 text-gray-100'
              }
            `}
          >
            <p className="whitespace-pre-wrap break-words">{message.content}</p>
          </div>
          <span className="text-xs text-gray-600 px-1">
            {formatTimestamp(message.timestamp)}
          </span>
        </div>
      ))}

      {interimTranscript && (
        <div className="flex flex-col gap-1 items-end">
          <div className="max-w-[85%] rounded-lg px-3 py-2 text-sm bg-blue-500/50 text-white border border-blue-400">
            <p className="whitespace-pre-wrap break-words italic">{interimTranscript}</p>
          </div>
          <span className="text-xs text-gray-500 px-1">Listening...</span>
        </div>
      )}

      {thinking && (
        <div className="flex flex-col gap-1 items-start">
          <div className="max-w-[85%] rounded-lg px-3 py-2 text-sm bg-gray-800 text-gray-400">
            <div className="flex items-center gap-2">
              <div className="flex gap-1">
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
              <span>AI is thinking...</span>
            </div>
          </div>
        </div>
      )}

      <div ref={endRef} />
    </div>
  );
}

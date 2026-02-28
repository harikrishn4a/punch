interface VoiceControlProps {
  listening: boolean;
  speaking: boolean;
  supported: boolean;
  onStartListening: () => void;
  onStopListening: () => void;
  disabled?: boolean;
}

export default function VoiceControl({
  listening,
  speaking,
  supported,
  onStartListening,
  onStopListening,
  disabled = false,
}: VoiceControlProps) {
  if (!supported) {
    return (
      <div className="flex flex-col items-center gap-2 p-4 bg-red-900/20 border border-red-800 rounded-lg">
        <p className="text-xs text-red-400">
          Web Speech API is not supported in this browser
        </p>
        <p className="text-xs text-gray-500">
          Please use Chrome, Edge, or Safari
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <button
        onClick={listening ? onStopListening : onStartListening}
        disabled={disabled || speaking}
        className={`
          w-16 h-16 rounded-full flex items-center justify-center
          transition-all duration-200 relative
          ${
            listening
              ? 'bg-red-600 hover:bg-red-500 shadow-lg shadow-red-500/50'
              : 'bg-blue-600 hover:bg-blue-500'
          }
          ${disabled || speaking ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
        `}
      >
        {listening ? (
          <svg
            className="w-8 h-8 text-white"
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <rect x="6" y="6" width="8" height="8" rx="1" />
          </svg>
        ) : (
          <svg
            className="w-8 h-8 text-white"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
            />
          </svg>
        )}

        {listening && (
          <span className="absolute inset-0 rounded-full animate-ping bg-red-400 opacity-75" />
        )}
      </button>

      <div className="text-center">
        {speaking && (
          <p className="text-xs text-blue-400 font-medium">AI speaking...</p>
        )}
        {listening && (
          <p className="text-xs text-red-400 font-medium">Listening...</p>
        )}
        {!listening && !speaking && (
          <p className="text-xs text-gray-500">
            {disabled ? 'Not connected' : 'Click to speak'}
          </p>
        )}
      </div>
    </div>
  );
}

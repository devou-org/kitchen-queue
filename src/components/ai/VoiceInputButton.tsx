'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Mic, Square } from 'lucide-react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export interface VoiceInputButtonProps {
  baseText: string;
  onTranscriptChange: (nextText: string) => void;
  onError?: (message: string) => void;
  onListeningChange?: (listening: boolean) => void;
  disabled?: boolean;
  lang?: string;
}

export function VoiceInputButton({
  baseText,
  onTranscriptChange,
  onError,
  onListeningChange,
  disabled = false,
  lang = 'en-IN',
}: VoiceInputButtonProps) {
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const manualStopRef = useRef(false);
  const prefixRef = useRef<string>('');
  const finalTranscriptRef = useRef<string>('');
  const latestTextRef = useRef<string>(baseText);
  const disabledRef = useRef(disabled);
  const onTranscriptRef = useRef(onTranscriptChange);
  const onErrorRef = useRef(onError);
  const onListeningRef = useRef(onListeningChange);
  const startSessionRef = useRef<(initialPrefix: string) => void>(() => {});

  useEffect(() => {
    latestTextRef.current = baseText;
  }, [baseText]);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    onTranscriptRef.current = onTranscriptChange;
  }, [onTranscriptChange]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    onListeningRef.current = onListeningChange;
  }, [onListeningChange]);

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore if already stopped
    }
  }, []);

  useEffect(() => {
    if (disabled && isListening) {
      stopListening();
    }
  }, [disabled, isListening, stopListening]);

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore cleanup errors
      }
      recognitionRef.current = null;
    };
  }, []);

  const startSession = useCallback(
    (initialPrefix: string) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        onErrorRef.current?.(
          'Voice input is not supported in this browser. Please use Chrome, Edge, or Safari.'
        );
        return;
      }

      try {
        const recognition = new Ctor();
        recognition.lang = lang;
        recognition.interimResults = true;
        recognition.continuous = true;
        recognition.maxAlternatives = 1;

        const trimmedBase = initialPrefix.trim();
        prefixRef.current = trimmedBase ? `${trimmedBase} ` : '';
        finalTranscriptRef.current = '';

        recognition.onstart = () => {
          setIsListening(true);
          onListeningRef.current?.(true);
        };

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          let interim = '';
          let finalChunk = '';

          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            const transcript = result?.[0]?.transcript || '';
            if (result.isFinal) {
              finalChunk += transcript;
            } else {
              interim += transcript;
            }
          }

          if (finalChunk) {
            finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalChunk}`.trim();
          }

          const parts = [prefixRef.current.trim(), finalTranscriptRef.current, interim.trim()].filter(
            Boolean
          );
          const combined = parts.join(' ').replace(/\s+/g, ' ').trimStart();
          latestTextRef.current = combined;
          onTranscriptRef.current(combined);
        };

        recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
          const err = event.error;
          if (err === 'aborted' || err === 'no-speech') return;
          manualStopRef.current = true;
          if (err === 'not-allowed' || err === 'service-not-allowed') {
            onErrorRef.current?.(
              'Microphone access was denied. Please allow mic permission in your browser settings.'
            );
          } else if (err === 'audio-capture') {
            onErrorRef.current?.('No microphone was found on this device.');
          } else if (err === 'network') {
            onErrorRef.current?.('Network error during speech recognition. Please try again.');
          } else {
            onErrorRef.current?.('Could not capture voice input. Please try again.');
          }
        };

        recognition.onend = () => {
          recognitionRef.current = null;
          if (!manualStopRef.current && !disabledRef.current) {
            // Browser ended session on silence; seamlessly resume until user taps Stop
            startSessionRef.current(latestTextRef.current);
            return;
          }
          setIsListening(false);
          onListeningRef.current?.(false);
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch {
        manualStopRef.current = true;
        setIsListening(false);
        onListeningRef.current?.(false);
        onErrorRef.current?.('Unable to start voice recognition. Please try again.');
      }
    },
    [lang]
  );

  useEffect(() => {
    startSessionRef.current = startSession;
  }, [startSession]);

  const handleToggle = () => {
    if (disabled) return;

    if (isListening) {
      stopListening();
      return;
    }

    manualStopRef.current = false;
    startSession(baseText);
  };

  return (
    <>
      {isListening && (
        <style>{`
          @keyframes qdineVoicePulse {
            0%, 100% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.35); }
            50% { box-shadow: 0 0 0 6px rgba(220, 38, 38, 0); }
          }
        `}</style>
      )}
      <button
        type="button"
        onClick={handleToggle}
        disabled={disabled}
        title={isListening ? 'Stop voice input' : 'Speak in English'}
        aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
        aria-pressed={isListening}
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '50%',
          border: isListening ? '1px solid #FCA5A5' : '1px solid #E2E8F0',
          background: isListening ? '#FEF2F2' : '#FFFFFF',
          color: isListening ? '#DC2626' : '#475569',
          cursor: disabled ? 'not-allowed' : 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'all 0.15s ease',
          animation: isListening ? 'qdineVoicePulse 1.4s ease-in-out infinite' : undefined,
        }}
      >
        {isListening ? <Square size={11} fill="#DC2626" /> : <Mic size={15} />}
      </button>
    </>
  );
}


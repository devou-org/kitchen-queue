'use client';

import { useState, useRef, useCallback, useEffect } from 'react';

interface UseVoiceToTextOptions {
  slug?: string;
  lang?: string;
  onTranscript: (text: string, isFinal: boolean) => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useVoiceToText({ slug, lang = 'en-IN', onTranscript }: UseVoiceToTextOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  useEffect(() => {
    const hasSpeechApi = Boolean(getSpeechRecognitionConstructor());
    const hasMediaRecorder =
      typeof window !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';
    setIsSupported(hasSpeechApi || hasMediaRecorder);

    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {}
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const clearVoiceError = useCallback(() => setVoiceError(null), []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    setIsListening(false);
  }, []);

  const startFallbackRecorder = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setIsListening(false);

        const chunks = audioChunksRef.current;
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 1000) {
          setVoiceError('No speech detected. Please try speaking again.');
          return;
        }

        setIsTranscribing(true);
        try {
          const formData = new FormData();
          formData.append('audio', blob, 'voice-query.webm');
          const res = await fetch('/api/ai/transcribe', {
            method: 'POST',
            headers: slug ? { 'x-restaurant-slug': slug } : undefined,
            body: formData,
          });
          const data = await res.json();
          if (data.success && data.text) {
            onTranscriptRef.current(data.text.trim(), true);
          } else {
            setVoiceError(data.error || 'Could not transcribe audio. Please try again.');
          }
        } catch {
          setVoiceError('Failed to transcribe audio. Please check your connection.');
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start();
      setIsListening(true);
    } catch (err: any) {
      setIsListening(false);
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setVoiceError('Microphone permission denied. Please allow mic access in your browser.');
      } else {
        setVoiceError('Unable to access microphone on this device.');
      }
    }
  }, [slug]);

  const startListening = useCallback(() => {
    setVoiceError(null);

    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      // Fallback to MediaRecorder + /api/ai/transcribe for browsers without Web Speech API (e.g. Firefox)
      if (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined') {
        startFallbackRecorder();
      } else {
        setVoiceError('Voice input is not supported in this browser.');
      }
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognitionRef.current = recognition;
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: any) => {
        let finalText = '';
        let interimText = '';

        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript || '';
          if (result.isFinal) {
            finalText += transcript;
          } else {
            interimText += transcript;
          }
        }

        const combined = (finalText || interimText).trim();
        if (combined) {
          onTranscriptRef.current(combined, Boolean(finalText && !interimText));
        }
      };

      recognition.onerror = (event: any) => {
        setIsListening(false);
        const code = event?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError('Microphone permission denied. Please allow mic access in your browser.');
        } else if (code === 'no-speech') {
          setVoiceError('No speech detected. Please try again.');
        } else if (code === 'audio-capture') {
          setVoiceError('No microphone found on this device.');
        } else if (code === 'network') {
          setVoiceError('Voice recognition network error. Please check your connection.');
        } else if (code !== 'aborted') {
          setVoiceError('Voice input stopped unexpectedly. Please try again.');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
      setVoiceError('Could not start voice recognition.');
    }
  }, [lang, startFallbackRecorder]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else if (!isTranscribing) {
      startListening();
    }
  }, [isListening, isTranscribing, startListening, stopListening]);

  return {
    isListening,
    isTranscribing,
    isSupported,
    voiceError,
    clearVoiceError,
    startListening,
    stopListening,
    toggleListening,
  };
}

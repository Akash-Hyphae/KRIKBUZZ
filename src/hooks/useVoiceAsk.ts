import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceLang = 'en-IN' | 'en-US' | 'hi-IN';
export type VoiceInputState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'denied'
  | 'error'
  | 'unsupported';

export type SpeechPlaybackState = 'idle' | 'speaking' | 'paused';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((event: Event) => void) | null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((event: Event) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export const VOICE_LANG_OPTIONS: Array<{ value: VoiceLang; label: string }> = [
  { value: 'en-IN', label: 'English (IN)' },
  { value: 'en-US', label: 'English (US)' },
  { value: 'hi-IN', label: 'हिन्दी (Hindi)' },
];

export function useVoiceAsk(options: {
  onTranscript?: (text: string, isFinal: boolean) => void;
}) {
  const ctor = getSpeechRecognitionCtor();
  const supported = Boolean(ctor);

  const [state, setState] = useState<VoiceInputState>(supported ? 'idle' : 'unsupported');
  const [lang, setLang] = useState<VoiceLang>('en-IN');
  const [interimText, setInterimText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const onTranscriptRef = useRef(options.onTranscript);
  const finalBufferRef = useRef('');
  const hadErrorRef = useRef(false);

  useEffect(() => {
    onTranscriptRef.current = options.onTranscript;
  }, [options.onTranscript]);

  const stopListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
    }
  }, []);

  const startListening = useCallback(() => {
    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      setState('unsupported');
      setErrorMessage(
        'Voice input is not supported in this browser. Type your question below instead.'
      );
      return;
    }

    // Abort any prior active recognition session cleanly
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    finalBufferRef.current = '';
    hadErrorRef.current = false;
    setInterimText('');
    setErrorMessage(null);

    try {
      // Uses browser Web Speech API directly on user click; no raw audio is recorded or persisted.
      const recognition = new RecognitionCtor();
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setState('listening');
      };

      recognition.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) {
            finalChunk += text;
          } else {
            interim += text;
          }
        }
        if (finalChunk) {
          finalBufferRef.current = `${finalBufferRef.current} ${finalChunk}`.trim();
        }
        const combined = `${finalBufferRef.current} ${interim}`.trim();
        setInterimText(interim.trim());
        if (combined) {
          onTranscriptRef.current?.(combined, Boolean(finalChunk && !interim));
        }
      };

      recognition.onerror = (event) => {
        hadErrorRef.current = true;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setState('denied');
          setErrorMessage(
            'Microphone permission denied. Allow microphone access in browser settings or type your question.'
          );
          return;
        }
        if (event.error === 'no-speech') {
          setState('error');
          setErrorMessage('No speech detected. Click the microphone and try speaking clearly.');
          return;
        }
        if (event.error === 'aborted') {
          setState('idle');
          return;
        }
        if (event.error === 'network') {
          setState('error');
          setErrorMessage('Speech recognition network error. Check your connection or type instead.');
          return;
        }
        setState('error');
        setErrorMessage(`Speech recognition failed (${event.error}). You can edit or type your question.`);
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setInterimText('');
        if (hadErrorRef.current) return;
        if (finalBufferRef.current) {
          setState('processing');
          onTranscriptRef.current?.(finalBufferRef.current, true);
          window.setTimeout(() => {
            setState((prev) => (prev === 'processing' ? 'idle' : prev));
          }, 350);
        } else {
          setState('idle');
        }
      };

      recognitionRef.current = recognition;
      setState('listening');
      recognition.start();
    } catch {
      setState('error');
      setErrorMessage('Could not start voice recognition. Please type your question below.');
    }
  }, [lang]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    supported,
    state,
    lang,
    setLang,
    interimText,
    errorMessage,
    clearError: () => {
      setErrorMessage(null);
      if (supported) setState('idle');
    },
    startListening,
    stopListening,
  };
}

export function useSpeechOutput() {
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>('');
  const [rate, setRate] = useState<number>(1);
  const [playbackState, setPlaybackState] = useState<SpeechPlaybackState>('idle');
  const [activeUtteranceId, setActiveUtteranceId] = useState<string | null>(null);
  const lastTextRef = useRef<{ text: string; id: string } | null>(null);

  useEffect(() => {
    if (!supported) return;
    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const filtered = all.filter(
        (v) => v.lang.toLowerCase().startsWith('en') || v.lang.toLowerCase().startsWith('hi')
      );
      const list = filtered.length > 0 ? filtered : all;
      setVoices(list);
      setSelectedVoiceURI((prev) => {
        if (prev && list.some((v) => v.voiceURI === prev)) return prev;
        const preferred =
          list.find((v) => v.lang.toLowerCase() === 'en-in') ||
          list.find((v) => v.lang.toLowerCase().startsWith('en')) ||
          list[0];
        return preferred?.voiceURI || '';
      });
    };

    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    };
  }, [supported]);

  const stop = useCallback(() => {
    if (!supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    setPlaybackState('idle');
    setActiveUtteranceId(null);
  }, [supported]);

  const speak = useCallback(
    (text: string, id: string, overrideLang?: VoiceLang) => {
      if (!supported || !text.trim()) return;
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = Math.max(0.75, Math.min(1.5, rate));

      let voice = voices.find((v) => v.voiceURI === selectedVoiceURI);
      if (overrideLang === 'hi-IN') {
        const hiVoice = voices.find((v) => v.lang.toLowerCase().startsWith('hi'));
        if (hiVoice) voice = hiVoice;
        utterance.lang = 'hi-IN';
      } else if (voice) {
        utterance.lang = voice.lang;
      } else {
        utterance.lang = overrideLang || 'en-IN';
      }
      if (voice) utterance.voice = voice;

      utterance.onstart = () => {
        setPlaybackState('speaking');
        setActiveUtteranceId(id);
      };
      utterance.onpause = () => setPlaybackState('paused');
      utterance.onresume = () => setPlaybackState('speaking');
      utterance.onend = () => {
        setPlaybackState('idle');
        setActiveUtteranceId(null);
      };
      utterance.onerror = () => {
        setPlaybackState('idle');
        setActiveUtteranceId(null);
      };

      lastTextRef.current = { text, id };
      window.speechSynthesis.speak(utterance);
    },
    [supported, rate, voices, selectedVoiceURI]
  );

  const togglePauseResume = useCallback(() => {
    if (!supported) return;
    if (playbackState === 'speaking') {
      window.speechSynthesis.pause();
      setPlaybackState('paused');
    } else if (playbackState === 'paused') {
      window.speechSynthesis.resume();
      setPlaybackState('speaking');
    }
  }, [supported, playbackState]);

  const replay = useCallback(
    (text: string, id: string, overrideLang?: VoiceLang) => {
      speak(text, id, overrideLang);
    },
    [speak]
  );

  return {
    supported,
    voices,
    selectedVoiceURI,
    setSelectedVoiceURI,
    rate,
    setRate,
    playbackState,
    activeUtteranceId,
    speak,
    togglePauseResume,
    stop,
    replay,
  };
}

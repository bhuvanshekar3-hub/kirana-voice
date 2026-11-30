import type { LanguageMode } from '../types/billing';

export interface SpeechCallbacks {
  onStart?: () => void;
  onInterim?: (transcript: string) => void;
  onFinal?: (transcript: string) => void;
  onError?: (message: string, isPermissionDenied?: boolean) => void;
  onEnd?: () => void;
}

export interface SpeechAdapter {
  readonly providerName: string;
  readonly requiresApiKey: boolean;
  isSupported(): boolean;
  hasApiKeyConfigured(): boolean;
  startContinuous(lang: LanguageMode, callbacks: SpeechCallbacks): void;
  stop(): void;
  speak(text: string, lang: LanguageMode): void;
}

interface BrowserSpeechResultAlternative {
  transcript: string;
  confidence?: number;
}

interface BrowserSpeechResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechResultAlternative;
}

interface BrowserSpeechEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechResult;
  };
}

interface BrowserSpeechErrorEvent {
  error?: string;
  message?: string;
}

interface BrowserSpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechEvent) => void) | null;
  onerror: ((event: BrowserSpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function mapLanguageToBcp47(lang: LanguageMode): string {
  return lang === 'kn' ? 'kn-IN' : 'en-IN';
}

function isSecureOriginContext(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

function selectBestAlternative(res: BrowserSpeechResult): string {
  let best = res[0]?.transcript?.trim() ?? '';
  let bestScore = -1;

  for (let idx = 0; idx < res.length; idx += 1) {
    const candidate = res[idx]?.transcript?.trim() ?? '';
    if (!candidate) continue;
    let score = 0;
    if (/\d/.test(candidate)) score += 3;
    if (/[\u0C80-\u0CFF]/.test(candidate)) score += 2;
    if (idx === 0) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

export class BrowserSpeechAdapter implements SpeechAdapter {
  readonly providerName = 'Browser Web Speech API (kn-IN / en-IN)';
  readonly requiresApiKey = false;

  private recognition: BrowserSpeechRecognitionInstance | null = null;
  private shouldKeepListening = false;
  private isSpeakingTts = false;
  private currentLang: LanguageMode = 'kn';
  private callbacks: SpeechCallbacks = {};
  private lastEmittedFinal = '';
  private lastEmittedAt = 0;
  private restartTimer: number | null = null;
  private ttsSafetyTimer: number | null = null;

  isSupported(): boolean {
    return getSpeechRecognitionCtor() !== null;
  }

  hasApiKeyConfigured(): boolean {
    return true;
  }

  startContinuous(lang: LanguageMode, callbacks: SpeechCallbacks): void {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError?.(
        'Browser SpeechRecognition is not supported here. Use Chrome/Edge or manual billing.',
        false
      );
      return;
    }

    if (!isSecureOriginContext()) {
      callbacks.onError?.(
        'Mobile browsers block mic on HTTP LAN IPs. Use HTTPS tunnel or enable chrome://flags/#unsafely-treat-insecure-origin-as-secure.',
        true
      );
      return;
    }

    this.clearTimers();
    this.abortCurrentInstance();

    this.shouldKeepListening = true;
    this.currentLang = lang;
    this.callbacks = callbacks;

    if (!this.isSpeakingTts) {
      this.spawnRecognitionInstance(Ctor);
    }
  }

  private clearTimers(): void {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.ttsSafetyTimer !== null) {
      window.clearTimeout(this.ttsSafetyTimer);
      this.ttsSafetyTimer = null;
    }
  }

  private abortCurrentInstance(): void {
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // Ignore cleanup errors
      }
      this.recognition = null;
    }
  }

  private scheduleRestart(delayMs = 150): void {
    if (!this.shouldKeepListening || this.isSpeakingTts) return;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
    }
    this.restartTimer = window.setTimeout(() => {
      this.restartTimer = null;
      if (!this.shouldKeepListening || this.isSpeakingTts || this.recognition !== null) return;
      const Ctor = getSpeechRecognitionCtor();
      if (Ctor) {
        this.spawnRecognitionInstance(Ctor);
      }
    }, delayMs);
  }

  private spawnRecognitionInstance(Ctor: SpeechRecognitionCtor): void {
    if (!this.shouldKeepListening || this.isSpeakingTts) return;

    const rec = new Ctor();
    rec.lang = mapLanguageToBcp47(this.currentLang);
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;

    rec.onstart = () => {
      this.callbacks.onStart?.();
    };

    rec.onresult = (event: BrowserSpeechEvent) => {
      if (this.isSpeakingTts) return;
      let interimCombined = '';

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const text = selectBestAlternative(res);
        if (!text) continue;

        if (res.isFinal) {
          const now = Date.now();
          const normalized = text.toLowerCase();
          if (normalized === this.lastEmittedFinal && now - this.lastEmittedAt < 1100) {
            continue;
          }
          this.lastEmittedFinal = normalized;
          this.lastEmittedAt = now;
          this.callbacks.onFinal?.(text);
        } else {
          interimCombined = interimCombined ? `${interimCombined} ${text}` : text;
        }
      }

      if (interimCombined) {
        this.callbacks.onInterim?.(interimCombined);
      }
    };

    rec.onerror = (event: BrowserSpeechErrorEvent) => {
      const code = event.error ?? 'unknown';
      if (code === 'no-speech' || code === 'aborted') {
        return;
      }
      const permissionDenied = code === 'not-allowed' || code === 'service-not-allowed';
      this.shouldKeepListening = false;
      this.callbacks.onError?.(
        permissionDenied
          ? 'Microphone permission denied. Enable mic access in browser settings or use manual billing.'
          : `Speech recognition error (${code}). Accepted items are safe—resume or edit manually.`,
        permissionDenied
      );
    };

    rec.onend = () => {
      this.recognition = null;
      if (this.shouldKeepListening && !this.isSpeakingTts) {
        this.scheduleRestart(150);
      } else if (!this.shouldKeepListening) {
        this.callbacks.onEnd?.();
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.recognition = null;
      if (this.shouldKeepListening && !this.isSpeakingTts) {
        this.scheduleRestart(250);
      }
    }
  }

  stop(): void {
    this.shouldKeepListening = false;
    this.isSpeakingTts = false;
    this.clearTimers();
    this.abortCurrentInstance();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore TTS cancel errors
      }
    }
  }

  speak(text: string, lang: LanguageMode): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    const finishTtsAndResumeMic = () => {
      if (this.ttsSafetyTimer !== null) {
        window.clearTimeout(this.ttsSafetyTimer);
        this.ttsSafetyTimer = null;
      }
      this.isSpeakingTts = false;
      if (this.shouldKeepListening) {
        this.scheduleRestart(160);
      }
    };

    try {
      window.speechSynthesis.cancel();
      // Pause microphone capture while TTS speaks so the app never transcribes its own voice
      this.isSpeakingTts = true;
      this.abortCurrentInstance();

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = mapLanguageToBcp47(lang);
      utterance.onend = finishTtsAndResumeMic;
      utterance.onerror = finishTtsAndResumeMic;

      // Safety fallback in case mobile browser does not fire utterance.onend
      const estimatedMs = Math.min(4500, Math.max(1400, text.length * 75));
      this.ttsSafetyTimer = window.setTimeout(finishTtsAndResumeMic, estimatedMs);

      window.speechSynthesis.speak(utterance);
    } catch {
      finishTtsAndResumeMic();
    }
  }
}

export class OptionalCloudSpeechAdapter implements SpeechAdapter {
  readonly providerName = 'Optional Cloud Speech Provider (Env Key)';
  readonly requiresApiKey = true;

  private readonly apiKey = (import.meta.env.VITE_VOICE_API_KEY as string | undefined)?.trim() ?? '';

  isSupported(): boolean {
    return this.hasApiKeyConfigured();
  }

  hasApiKeyConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  startContinuous(lang: LanguageMode, callbacks: SpeechCallbacks): void {
    void lang;
    if (!this.hasApiKeyConfigured()) {
      callbacks.onError?.(
        'API key not set (VITE_VOICE_API_KEY missing). Switch to Browser Speech or use manual billing.',
        false
      );
      return;
    }
    callbacks.onError?.(
      'External cloud provider hook configured; no built-in endpoint enabled in offline local mode.',
      false
    );
  }

  stop(): void {
    // No active stream when unconfigured
  }

  speak(text: string, lang: LanguageMode): void {
    void text;
    void lang;
  }
}
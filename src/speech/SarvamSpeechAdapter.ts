import { BrowserSpeechAdapter, type SpeechAdapter, type SpeechCallbacks } from './SpeechAdapter';
import type { LanguageMode } from '../types/billing';

export type Engine = 'Sarvam Saaras v4' | 'Browser Fallback';
export type SpeechStatus = 'idle' | 'listening' | 'transcribing' | 'fallback';

const KEY = (import.meta.env.VITE_SARVAM_API_KEY as string | undefined)?.trim() ?? '';
const KEYTERMS = ['akki', 'enne', 'sakkare', 'bele', 'haalu', 'kilo', 'litre', 'packet', 'Parle-G', 'Maggi', 'Tata Salt'];
const SILENCE_MS = 1200;
const VOLUME_THRESHOLD = 0.025; // raise if the hall is noisy

export class SarvamSpeechAdapter implements SpeechAdapter {
  readonly providerName = 'Sarvam Saaras v4 + Browser Fallback';
  readonly requiresApiKey = true;
  onStatus: (status: SpeechStatus, engine?: Engine) => void = () => {};

  private browser = new BrowserSpeechAdapter();
  private cb: SpeechCallbacks = {};
  private lang: LanguageMode = 'kn';
  private run = 0; // bumping this cancels all in-flight work
  private active = false;
  private fellBack = false;
  private started = false;
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private audio: AudioContext | null = null;
  private meter = 0;
  private finishDone: (() => void) | null = null;

  isSupported() {
    return typeof MediaRecorder !== 'undefined' || this.browser.isSupported();
  }

  hasApiKeyConfigured() {
    return KEY.length > 0;
  }

  startContinuous(lang: LanguageMode, callbacks: SpeechCallbacks) {
    this.stop();
    this.lang = lang;
    this.cb = callbacks;
    this.active = true;
    this.fellBack = false;
    this.started = false;
    if (!KEY || typeof MediaRecorder === 'undefined') {
      this.fallback();
    } else {
      void this.record();
    }
  }

  private async record() {
    const run = this.run;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (run !== this.run) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      this.recorder = recorder;
      const chunks: Blob[] = [];
      let heard = false;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        if (run !== this.run) return;
        const send = heard || this.finishDone !== null;
        this.release();
        // Force plain 'audio/webm' MIME header because Sarvam rejects 'audio/webm;codecs=opus'
        if (send) void this.send(new Blob(chunks, { type: 'audio/webm' }), run);
        else void this.record();
      };
      recorder.start();

      this.audio = new AudioContext();
      void this.audio.resume();
      const analyser = this.audio.createAnalyser();
      this.audio.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      const start = Date.now();
      let lastVoice = start;
      this.meter = window.setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
        const now = Date.now();
        if (rms > VOLUME_THRESHOLD) {
          heard = true;
          lastVoice = now;
        }
        const done = (heard && now - lastVoice > SILENCE_MS) || now - start > 20000;
        if (done && recorder.state === 'recording') recorder.stop();
      }, 100);

      this.onStatus('listening');
      if (!this.started) {
        this.started = true;
        this.cb.onStart?.();
      }
    } catch (err) {
      console.warn('Recording failed', err);
      if (run === this.run) this.fallback();
    }
  }

  private async send(blob: Blob, run: number) {
    this.onStatus('transcribing');
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 5000);
    try {
      const form = new FormData();
      form.append('file', blob, 'utterance.webm');
      form.append('model', 'saaras:v4');
      form.append('language_code', 'kn-IN');
      form.append('mode', 'translit');
      form.append('keyterms', JSON.stringify(KEYTERMS));
      const res = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': KEY },
        body: form,
        signal: abort.signal,
      });
      if (!res.ok) throw new Error(`Sarvam ${res.status}: ${await res.text()}`);
      const json = (await res.json()) as { transcript?: string };
      if (run !== this.run) return;
      const text = json.transcript?.trim();
      this.onStatus(this.finishDone ? 'idle' : 'listening', 'Sarvam Saaras v4');
      if (text) this.cb.onFinal?.(text);
      this.settle(run);
    } catch (err) {
      console.warn(err);
      if (run !== this.run) return;
      if (this.finishDone) {
        this.cb.onError?.('Sarvam failed. Tap a demo chip or start a new bill.');
        this.settle(run);
      } else {
        this.fallback();
      }
    } finally {
      window.clearTimeout(timeout);
    }
  }

  // If onFinal called speak() or stop(), run has changed and that call now owns the mic.
  private settle(run: number) {
    const done = this.finishDone;
    this.finishDone = null;
    if (run !== this.run) return;
    if (done) done();
    else if (this.active) void this.record();
  }

  private fallback() {
    this.run += 1;
    this.release();
    this.fellBack = true;
    this.onStatus('fallback', 'Browser Fallback');
    // Recorded audio cannot be replayed into Web Speech, so the speaker must repeat.
    this.browser.startContinuous(this.lang, {
      ...this.cb,
      onFinal: (t) => {
        this.onStatus('fallback', 'Browser Fallback');
        this.cb.onFinal?.(t);
      },
    });
  }

  /** Stop button: transcribe what has been recorded, then call done. */
  finish(done: () => void) {
    if (!this.fellBack && this.recorder?.state === 'recording') {
      this.finishDone = done;
      this.recorder.stop();
    } else {
      this.stop();
      done();
    }
  }

  private release() {
    window.clearInterval(this.meter);
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.recorder = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.audio?.close();
    this.audio = null;
  }

  stop() {
    this.run += 1;
    this.active = false;
    this.finishDone = null;
    this.release();
    this.browser.stop();
    this.onStatus('idle');
  }

  speak(text: string, lang: LanguageMode) {
    if (this.fellBack) return this.browser.speak(text, lang);
    this.run += 1;
    const run = this.run;
    this.finishDone = null;
    this.release();
    let resumed = false;
    const resume = () => {
      if (resumed || run !== this.run) return;
      resumed = true;
      if (this.active) void this.record();
    };
    if (!('speechSynthesis' in window)) return resume();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'kn' ? 'kn-IN' : 'en-IN';
    utterance.onend = resume;
    utterance.onerror = resume;
    window.setTimeout(resume, Math.min(4500, Math.max(1400, text.length * 75)));
    window.speechSynthesis.speak(utterance);
  }
}

export default SarvamSpeechAdapter;
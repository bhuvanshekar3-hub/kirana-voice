import { BrowserSpeechAdapter, type SpeechAdapter, type SpeechCallbacks } from './SpeechAdapter';
import type { LanguageMode } from '../types/billing';

export type Engine = 'Sarvam Saaras v4' | 'Browser Fallback';
export type SpeechStatus = 'idle' | 'listening' | 'paused' | 'transcribing' | 'fallback';

const KEY = (import.meta.env.VITE_SARVAM_API_KEY as string | undefined)?.trim() ?? '';
const KEYTERMS = ['akki', 'enne', 'sakkare', 'bele', 'haalu', 'kilo', 'litre', 'packet', 'Parle-G', 'Maggi', 'Tata Salt'];
const SILENCE_MS = 1400;
const VOLUME_THRESHOLD = 0.025; // raise if the hall is noisy

/** Instant, zero-latency audio cue using Web Audio API */
function playCue(type: 'start' | 'pause' | 'stop') {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    if (type === 'start') {
      // Rising two-tone chime: recording started
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.08);
    } else if (type === 'pause') {
      // Soft mid tone: paused
      osc.frequency.setValueAtTime(440, now);
    } else {
      // Falling two-tone chime: recording stopped
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(420, now + 0.08);
    }

    osc.start(now);
    osc.stop(now + 0.19);
    osc.onended = () => void ctx.close();
  } catch {
    // Ignore audio context restrictions if blocked
  }
}

export class SarvamSpeechAdapter implements SpeechAdapter {
  readonly providerName = 'Sarvam Saaras v4 + Browser Fallback';
  readonly requiresApiKey = true;
  onStatus: (status: SpeechStatus, engine?: Engine) => void = () => {};

  private browser = new BrowserSpeechAdapter();
  private cb: SpeechCallbacks = {};
  private lang: LanguageMode = 'kn';
  private run = 0;
  private active = false;
  private paused = false;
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
    this.stop(true);
    this.lang = lang;
    this.cb = callbacks;
    this.active = true;
    this.paused = false;
    this.fellBack = false;
    this.started = false;
    playCue('start');
    if (!KEY || typeof MediaRecorder === 'undefined') {
      this.fallback();
    } else {
      void this.record();
    }
  }

  pause() {
    if (!this.active || this.paused) return;
    this.run += 1;
    this.paused = true;
    this.finishDone = null;
    this.release();
    this.browser.stop();
    playCue('pause');
    this.onStatus('paused');
  }

  resume() {
    if (!this.active || !this.paused) return;
    this.paused = false;
    playCue('start');
    if (this.fellBack) {
      this.fallback();
    } else {
      void this.record();
    }
  }

  private async record() {
    if (this.paused || !this.active) return;
    const run = this.run;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (run !== this.run || this.paused) {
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
        if (run !== this.run || this.paused) return;
        const send = heard || this.finishDone !== null;
        this.release();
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
      if (run === this.run && !this.paused) this.fallback();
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
      this.onStatus(this.finishDone ? 'idle' : this.paused ? 'paused' : 'listening', 'Sarvam Saaras v4');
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

  private settle(run: number) {
    const done = this.finishDone;
    this.finishDone = null;
    if (run !== this.run) return;
    if (done) done();
    else if (this.active && !this.paused) void this.record();
  }

  private fallback() {
    this.run += 1;
    this.release();
    this.fellBack = true;
    this.onStatus('fallback', 'Browser Fallback');
    this.browser.startContinuous(this.lang, {
      ...this.cb,
      onFinal: (t) => {
        this.onStatus('fallback', 'Browser Fallback');
        this.cb.onFinal?.(t);
      },
    });
  }

  finish(done: () => void) {
    playCue('stop');
    if (!this.fellBack && !this.paused && this.recorder?.state === 'recording') {
      this.finishDone = done;
      this.recorder.stop();
    } else {
      this.stop(true);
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

  stop(silent = false) {
    const wasActive = this.active;
    this.run += 1;
    this.active = false;
    this.paused = false;
    this.finishDone = null;
    this.release();
    this.browser.stop();
    if (wasActive && !silent) playCue('stop');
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
      if (this.active && !this.paused) void this.record();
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
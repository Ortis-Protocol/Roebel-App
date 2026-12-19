/**
 * Live text from microphone audio, without a streaming speech service: the phrase being spoken is
 * sent to the normal transcription again and again and its text replaced each time. At a pause the
 * phrase is closed, so requests stay short however long someone speaks. Pure, so it is tested.
 */

/** 0–1 average level above which audio counts as speech. */
const SPEECH_RMS = 0.01;
const PAUSE_SECONDS = 0.7;
const MIN_PHRASE_SECONDS = 2.5;
const MAX_PHRASE_SECONDS = 20;
/** New audio needed before an open phrase is sent again. */
const REFRESH_SECONDS = 0.8;
/** Kept from before the first word, so its start is not cut off. */
const LEAD_IN_SECONDS = 0.4;
const ATTEMPTS = 2;

type Phrase = {
  chunks: Int16Array[];
  samples: number;
  /** Samples the current text covers. */
  heard: number;
  /** Samples of the last request, successful or not. */
  sent: number;
  closed: boolean;
  text: string;
  failures: number;
};

const newPhrase = (): Phrase => ({ chunks: [], samples: 0, heard: 0, sent: 0, closed: false, text: '', failures: 0 });

/**
 * Copies a microphone buffer into 16-bit samples. Android delivers a Uint8Array although expo-audio
 * documents an ArrayBuffer; passed to Int16Array directly, every byte would become its own sample
 * and speech would measure as silence.
 */
export function pcmSamples(data: ArrayBuffer | ArrayBufferView): Int16Array {
  const bytes = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
  const samples = new Int16Array(bytes.length >> 1);
  new Uint8Array(samples.buffer).set(bytes.subarray(0, samples.byteLength));
  return samples;
}

/** Average loudness of 16-bit samples, 0–1. */
export function rmsLevel(samples: Int16Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length) / 32768;
}

/** Mono 16-bit WAV file. */
export function encodeWav(chunks: Int16Array[], sampleRate: number): Uint8Array {
  const samples = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(44 + samples * 2);
  const view = new DataView(out.buffer);
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples * 2, true);
  let at = 44;
  for (const c of chunks) {
    out.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), at);
    at += c.byteLength;
  }
  return out;
}

export class LiveTranscript {
  private phrases: Phrase[] = [newPhrase()];
  private spoke = false;
  private silence = 0;
  private rate = 16000;
  private pumping: Promise<void> | null = null;
  private cancelled = false;
  private lastError: unknown = null;

  constructor(
    private transcribe: (wav: Uint8Array) => Promise<string>,
    private onText: (text: string) => void,
  ) {}

  get text(): string {
    return this.phrases.map((p) => p.text).filter(Boolean).join(' ');
  }

  /** Adds microphone audio; returns its loudness. */
  push(samples: Int16Array, sampleRate: number): number {
    const level = rmsLevel(samples);
    if (this.cancelled) return level;
    this.rate = sampleRate;
    const p = this.phrases[this.phrases.length - 1];
    p.chunks.push(samples);
    p.samples += samples.length;
    if (level >= SPEECH_RMS) {
      this.spoke = true;
      this.silence = 0;
    } else {
      this.silence += samples.length / sampleRate;
    }
    if (!this.spoke) {
      // Nothing said yet: keep only the lead-in. Silence makes speech models invent words.
      while (p.chunks.length > 1 && p.samples - p.chunks[0].length >= LEAD_IN_SECONDS * sampleRate) {
        p.samples -= p.chunks.shift()!.length;
      }
      return level;
    }
    const seconds = p.samples / sampleRate;
    if ((this.silence >= PAUSE_SECONDS && seconds >= MIN_PHRASE_SECONDS) || seconds >= MAX_PHRASE_SECONDS) this.close();
    this.pump();
    return level;
  }

  /** Transcribes what is left and returns the whole text. Throws when nothing could be recognised at all. */
  async finish(): Promise<string> {
    if (this.spoke) this.close();
    // Again after a request that was already running: it did not cover the ending.
    while (this.next()) await this.pump();
    await this.pumping;
    if (!this.text && this.lastError) throw this.lastError;
    return this.text;
  }

  cancel(): void {
    this.cancelled = true;
    this.phrases = [newPhrase()];
  }

  private close(): void {
    this.phrases[this.phrases.length - 1].closed = true;
    this.phrases.push(newPhrase());
    this.spoke = false;
    this.silence = 0;
  }

  private next(): Phrase | undefined {
    return this.phrases.find((p, i) => {
      if (p.closed) return p.heard < p.samples && p.failures < ATTEMPTS;
      return i === this.phrases.length - 1 && this.spoke && p.samples - p.sent >= REFRESH_SECONDS * this.rate;
    });
  }

  /** One request at a time, oldest phrase first. */
  private pump(): Promise<void> {
    if (!this.pumping) {
      if (!this.next()) return Promise.resolve();
      this.pumping = this.work().finally(() => {
        this.pumping = null;
      });
    }
    return this.pumping;
  }

  private async work(): Promise<void> {
    for (let p = this.next(); p && !this.cancelled; p = this.next()) {
      const covers = p.samples;
      const wasClosed = p.closed;
      p.sent = covers;
      try {
        const text = (await this.transcribe(encodeWav(p.chunks, this.rate))).trim();
        if (this.cancelled) return;
        p.text = text;
        p.heard = covers;
        if (p.closed && p.heard >= p.samples) p.chunks = [];
        this.onText(this.text);
      } catch (err) {
        this.lastError = err;
        // An open phrase is simply sent again with more audio; a closed one gets a second try.
        if (wasClosed) p.failures += 1;
      }
    }
  }
}

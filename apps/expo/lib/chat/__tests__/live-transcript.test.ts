import { LiveTranscript, encodeWav, rmsLevel, pcmSamples } from '../live-transcript';

const RATE = 16000;
const audio = (seconds: number, amplitude: number) => new Int16Array(Math.round(seconds * RATE)).fill(amplitude);
const speak = (t: LiveTranscript, seconds: number, amplitude = 3000) => {
  for (let s = 0; s < seconds - 1e-6; s += 0.1) t.push(audio(0.1, amplitude), RATE);
};
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const secondsOf = (wav: Uint8Array) => (wav.length - 44) / 2 / RATE;

describe('LiveTranscript', () => {
  it('writes a valid WAV header and measures loudness', () => {
    const wav = encodeWav([audio(0.5, 1), audio(0.5, 1)], RATE);
    expect(String.fromCharCode(...wav.slice(0, 4), ...wav.slice(8, 12))).toBe('RIFFWAVE');
    expect(new DataView(wav.buffer).getUint32(40, true)).toBe(RATE * 2);
    expect(rmsLevel(audio(0.1, 16384))).toBeCloseTo(0.5);
  });

  it('sends nothing while nobody speaks', async () => {
    const send = jest.fn(async () => 'x');
    const t = new LiveTranscript(send, () => {});
    speak(t, 5, 0);
    expect(await t.finish()).toBe('');
    expect(send).not.toHaveBeenCalled();
  });

  it('shows text while speaking and refines it', async () => {
    const seen: string[] = [];
    const t = new LiveTranscript(async (wav) => (secondsOf(wav) < 1.5 ? 'Stell' : 'Stelle einen Timer'), (x) => seen.push(x));
    speak(t, 1);
    await flush();
    speak(t, 1);
    await flush();
    expect(seen).toEqual(['Stell', 'Stelle einen Timer']);
  });

  it('closes a phrase at a pause and keeps its text', async () => {
    const lengths: number[] = [];
    const t = new LiveTranscript(async (wav) => `Satz${lengths.push(secondsOf(wav))}`, () => {});
    speak(t, 3);
    await flush();
    speak(t, 1, 0);
    await flush();
    const first = t.text;
    speak(t, 1);
    const all = await t.finish();
    expect(all.startsWith(`${first} `)).toBe(true);
    expect(lengths[lengths.length - 1]).toBeLessThan(2);
  });

  it('never has two requests at once', async () => {
    let open = 0;
    let most = 0;
    const t = new LiveTranscript(async () => {
      most = Math.max(most, ++open);
      await Promise.resolve();
      open--;
      return 'a';
    }, () => {});
    speak(t, 30);
    await t.finish();
    expect(most).toBe(1);
  });

  it('tries a failed ending again', async () => {
    let n = 0;
    const t = new LiveTranscript(async () => {
      if (++n === 1) throw new Error('offline');
      return 'Hallo';
    }, () => {});
    speak(t, 0.5);
    expect(await t.finish()).toBe('Hallo');
  });

  it('reports the error when nothing was recognised', async () => {
    const t = new LiveTranscript(async () => { throw new Error('offline'); }, () => {});
    speak(t, 1);
    await expect(t.finish()).rejects.toThrow('offline');
  });
});

describe('pcmSamples', () => {
  const pcm = Int16Array.from({ length: 1600 }, (_, i) => Math.round(Math.sin(i * 0.09) * 6000));

  it('reads the same samples from an ArrayBuffer (iOS) and a Uint8Array (Android)', () => {
    expect(pcmSamples(pcm.buffer)).toEqual(pcm);
    expect(pcmSamples(new Uint8Array(pcm.buffer))).toEqual(pcm);
    expect(rmsLevel(pcmSamples(new Uint8Array(pcm.buffer)))).toBeGreaterThan(0.1);
  });

  it('handles an unaligned view and an odd trailing byte', () => {
    const shifted = new Uint8Array(pcm.byteLength + 2);
    shifted.set(new Uint8Array(pcm.buffer), 1);
    expect(pcmSamples(shifted.subarray(1))).toEqual(pcm);
  });
});

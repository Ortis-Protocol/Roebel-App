import { useCallback, useEffect, useRef, useState } from 'react';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioStream } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { useSharedValue } from 'react-native-reanimated';
import { LiveTranscript, pcmSamples } from '@/lib/chat/live-transcript';

/** Hard cap so a forgotten microphone doesn't run forever. */
const MAX_SECONDS = 180;
/** The glow is tuned to an average speech level of about 0.03–0.2. */
const LEVEL_GAIN = 15.5;

const RECORD_MODE = {
  allowsRecording: true,
  playsInSilentMode: true,
  shouldPlayInBackground: false,
  interruptionMode: 'doNotMix',
} as const;
const PLAYBACK_MODE = { allowsRecording: false, playsInSilentMode: true } as const;

export type LiveDictationOptions = {
  /** Turns a local audio file into text (server speech recognition). */
  transcribe: (uri: string) => Promise<string>;
  /** Called once with the whole text when the person is done. */
  onText: (text: string) => void;
  notify: (message: string) => void;
  onPermissionDenied?: () => void;
};

let fileCount = 0;

/** Speak and see the words appear: microphone, live text and loudness for the voice screen. */
export function useLiveDictation({ transcribe, onText, notify, onPermissionDenied }: LiveDictationOptions) {
  const [phase, setPhase] = useState<'idle' | 'listening' | 'finishing'>('idle');
  const [text, setText] = useState('');
  /** The last request failed; cleared by the next one that works. */
  const [unreachable, setUnreachable] = useState(false);
  const level = useSharedValue(0);
  const transcript = useRef<LiveTranscript | null>(null);
  const seconds = useRef(0);
  const starting = useRef(false);
  const callbacks = useRef({ transcribe, onText, notify, onPermissionDenied });
  const finishRef = useRef<() => void>(() => {});
  const cancelFinish = useRef<() => void>(() => {});

  const { stream } = useAudioStream({
    sampleRate: 16000,
    channels: 1,
    encoding: 'int16',
    onBuffer: (buffer) => {
      const live = transcript.current;
      if (!live) return;
      const samples = pcmSamples(buffer.data);
      level.set(Math.min(1, live.push(samples, buffer.sampleRate) * LEVEL_GAIN));
      seconds.current += samples.length / buffer.sampleRate;
      if (seconds.current >= MAX_SECONDS) finishRef.current();
    },
  });

  const stopMicrophone = useCallback(() => {
    try {
      stream.stop();
    } catch {
      // Already released.
    }
    level.set(0);
    setAudioModeAsync(PLAYBACK_MODE).catch(() => {});
  }, [stream, level]);

  const start = useCallback(async () => {
    if (starting.current || transcript.current) return;
    starting.current = true;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        callbacks.current.onPermissionDenied?.();
        return;
      }
      await setAudioModeAsync(RECORD_MODE);
      seconds.current = 0;
      setText('');
      setUnreachable(false);
      transcript.current = new LiveTranscript(async (wav) => {
        const file = new File(Paths.cache, `diktat-${Date.now()}-${fileCount++}.wav`);
        try {
          file.write(wav);
          const heard = await callbacks.current.transcribe(file.uri);
          setUnreachable(false);
          return heard;
        } catch (err) {
          console.warn('[dictation] request failed', err);
          setUnreachable(true);
          throw err;
        } finally {
          if (file.exists) file.delete();
        }
      }, setText);
      await stream.start();
      setPhase('listening');
    } catch (err) {
      console.warn('[dictation] start failed', err);
      transcript.current = null;
      stopMicrophone();
      setPhase('idle');
      callbacks.current.notify('Das Mikrofon konnte nicht gestartet werden.');
    } finally {
      starting.current = false;
    }
  }, [stream, stopMicrophone]);

  const finish = useCallback(async () => {
    const live = transcript.current;
    if (!live) return;
    transcript.current = null;
    stopMicrophone();
    setPhase('finishing');
    const cancelled = { current: false };
    cancelFinish.current = () => {
      cancelled.current = true;
      live.cancel();
    };
    try {
      const spoken = await live.finish();
      if (cancelled.current) return;
      setPhase('idle');
      if (spoken) callbacks.current.onText(spoken);
      else callbacks.current.notify('Ich konnte nichts verstehen.');
    } catch (err) {
      if (cancelled.current) return;
      console.warn('[dictation] transcription failed', err);
      setPhase('idle');
      callbacks.current.notify('Die Spracherkennung ist gerade nicht erreichbar.');
    }
  }, [stopMicrophone]);

  const cancel = useCallback(() => {
    if (transcript.current) {
      transcript.current.cancel();
      transcript.current = null;
      stopMicrophone();
    }
    cancelFinish.current();
    setPhase('idle');
  }, [stopMicrophone]);

  useEffect(() => {
    callbacks.current = { transcribe, onText, notify, onPermissionDenied };
    finishRef.current = finish;
  });

  // Release the microphone when the screen goes away.
  useEffect(
    () => () => {
      if (!transcript.current) return;
      transcript.current.cancel();
      transcript.current = null;
      stopMicrophone();
    },
    [stopMicrophone],
  );

  return { phase, text, unreachable, level, start, finish, cancel };
}

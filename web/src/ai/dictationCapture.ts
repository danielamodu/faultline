import { DICTATION_SAMPLE_RATE } from '@tensorpass/aiconnect';
import type { Dictation, DictationEvent } from '@tensorpass/aiconnect';

export interface ActiveDictation {
  stop: () => Promise<string>;
  abort: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getBrowserSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isVoiceInputSupported(dictation: Dictation | null): boolean {
  return Boolean(dictation) || getBrowserSpeechRecognition() !== null;
}

function startBrowserSpeechDictation(
  onEvent: (event: DictationEvent) => void,
): ActiveDictation {
  const Ctor = getBrowserSpeechRecognition();
  if (!Ctor) {
    throw new Error('Voice dictation is not supported in this browser.');
  }

  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';

  let latestText = '';
  let finished = false;
  let resolveStop: ((text: string) => void) | null = null;

  recognition.onresult = (event) => {
    const parts: string[] = [];
    for (let i = 0; i < event.results.length; i += 1) {
      const text = event.results[i]?.[0]?.transcript ?? '';
      if (text) {
        parts.push(text);
      }
    }
    latestText = parts.join(' ').trim();
    if (latestText) {
      onEvent({ kind: 'partial', text: latestText });
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'aborted' || event.error === 'no-speech') {
      return;
    }
    onEvent({ kind: 'error', message: `Voice input error: ${event.error}` });
  };

  recognition.onend = () => {
    finished = true;
    if (resolveStop) {
      const done = resolveStop;
      resolveStop = null;
      done(latestText);
    }
  };

  recognition.start();

  return {
    stop: () =>
      new Promise<string>((resolve) => {
        if (finished) {
          resolve(latestText);
          return;
        }
        resolveStop = resolve;
        try {
          recognition.stop();
        } catch {
          resolve(latestText);
        }
      }),
    abort: () => {
      resolveStop = null;
      try {
        recognition.abort();
      } catch {
        // Ignore abort errors.
      }
    },
  };
}

function downsampleToInt16(input: Float32Array, inputRate: number, targetRate: number): Int16Array {
  if (inputRate <= targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }
    return out;
  }
  const ratio = inputRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
      count += 1;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

export async function startMicDictation(
  dictation: Dictation | null,
  onEvent: (event: DictationEvent) => void,
): Promise<ActiveDictation> {
  if (!dictation) {
    return startBrowserSpeechDictation(onEvent);
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is unavailable in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx({ sampleRate: DICTATION_SAMPLE_RATE });
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const controller = new AbortController();
  const language = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en';
  const session = dictation.start({ language }, onEvent, controller.signal);

  let closed = false;
  const cleanupAudio = () => {
    if (closed) {
      return;
    }
    closed = true;
    processor.onaudioprocess = null;
    try {
      source.disconnect();
      processor.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    for (const track of stream.getTracks()) {
      track.stop();
    }
    void ctx.close().catch(() => {});
  };

  processor.onaudioprocess = (event) => {
    if (closed) {
      return;
    }
    const channel = event.inputBuffer.getChannelData(0);
    const pcm = downsampleToInt16(channel, ctx.sampleRate, DICTATION_SAMPLE_RATE);
    session.sendFrame(pcm);
  };

  source.connect(processor);
  processor.connect(ctx.destination);

  return {
    stop: async () => {
      cleanupAudio();
      return session.finish();
    },
    abort: () => {
      cleanupAudio();
      controller.abort();
    },
  };
}

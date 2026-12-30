import { DICTATION_SAMPLE_RATE } from '@tensorpass/aiconnect';
import type { Dictation, DictationEvent } from '@tensorpass/aiconnect';

export interface ActiveDictation {
  stop: () => Promise<string>;
  abort: () => void;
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
  dictation: Dictation,
  onEvent: (event: DictationEvent) => void,
): Promise<ActiveDictation> {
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

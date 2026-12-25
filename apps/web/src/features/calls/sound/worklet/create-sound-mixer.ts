import { P, match } from 'ts-pattern';
import { createInterruptDetector } from './create-interrupt-detector.ts';
import type { InterruptDetector } from './create-interrupt-detector.ts';

interface MixerLevels {
  readonly kind: 'levels';
  readonly mic: number;
  readonly threshold: number;
  readonly output: number;
  readonly queued: number;
  readonly gain: number;
  readonly target: number;
  readonly detected: boolean;
}

// What the page hears from the mixer: the microphone's next 20 ms, or what happened.
export type MixerNews =
  | Int16Array<ArrayBuffer>
  | 'calibrated'
  | 'overlap'
  | 'quiet'
  | 'paused'
  | 'playing'
  | 'listening'
  | { readonly kind: 'drained'; readonly reply: number }
  | MixerLevels;

export type MixerOrder =
  | ArrayBuffer
  | 'ready'
  | 'heard'
  | 'reset'
  | 'mute'
  | 'unmute'
  | { readonly kind: 'response' | 'finished'; readonly reply: number };

export interface SoundMixer {
  readonly receive: (order: MixerOrder) => void;

  // Takes what the microphone gave and fills what plays, for the same moment.
  readonly mix: (input: Float32Array | undefined, output: Float32Array) => void;
}

interface Playback {
  queue: Int16Array[];
  offset: number;
  gain: number;
  target: number;
  step: number;
  last: number;
  isPlaying: boolean;

  // A reply that you spoke over is dropped, and what arrives for the next one waits here.
  isDropping: boolean;
  replacement: Int16Array[] | null;

  // The frames since something last played, which allow for speech that starts over the last packet.
  tail: number;
  reply: number;
  isFinished: boolean;
}

interface Capture {
  frame: Int16Array<ArrayBuffer>;
  index: number;
  power: number;
  recent: Int16Array<ArrayBuffer>[];
  isMuted: boolean;
  isConnected: boolean;
  isInterrupting: boolean;
  silence: number;
}

const FRAME = 480;
const CALIBRATION_FRAMES = 15;
const TAIL_FRAMES = 10;
const QUIET_FRAMES = 10;

// The browser hears its own room for 300 ms first. Then it sends what the microphone hears, plays what
// arrives, and lowers a reply when you speak over it.
export function createSoundMixer(sampleRate: number, post: (news: MixerNews) => void): SoundMixer {
  const room: number[] = [];
  const heard: { detector: InterruptDetector | null } = { detector: null };

  const playback: Playback = {
    queue: [],
    offset: 0,
    gain: 1,
    target: 1,
    step: 0,
    last: 0,
    isPlaying: false,
    isDropping: false,
    replacement: null,
    tail: 0,
    reply: 0,
    isFinished: false,
  };

  const capture: Capture = {
    frame: new Int16Array(FRAME),
    index: 0,
    power: 0,
    recent: [],
    isMuted: false,
    isConnected: false,
    isInterrupting: false,
    silence: 0,
  };

  const fade = (target: number): void => {
    if (playback.target === target) {
      return;
    }

    playback.target = target;

    const dip = target < 1 ? 0.08 : 0.18;
    const seconds = target === 0 ? 0.1 : dip;

    playback.step = (target - playback.gain) / Math.round(seconds * sampleRate);
  };

  const takeSpeech = (detected: boolean, claim: boolean): void => {
    if (capture.isInterrupting) {
      capture.silence = detected ? 0 : capture.silence + 1;

      if (capture.silence >= QUIET_FRAMES) {
        post('quiet');

        capture.isInterrupting = false;
      }
    } else if (!playback.isDropping && claim) {
      capture.isInterrupting = true;
      capture.silence = 0;

      post('overlap');
    } else if (!playback.isDropping && playback.isFinished && playback.tail === 0) {
      playback.isFinished = false;

      post({ kind: 'drained', reply: playback.reply });
    }
  };

  const sendFrame = (): void => {
    // A miss may delay the fade, but never discards what you said. The last 60 ms wait, so nixie hears
    // of speech over a reply before it hears the sound of it.
    capture.recent.push(capture.frame);

    const oldest = capture.recent.length > 3 ? capture.recent.shift() : undefined;

    post(oldest ?? new Int16Array(FRAME));

    capture.frame = new Int16Array(FRAME);

    capture.index = 0;
  };

  const takeFrame = (): void => {
    const level = readLevel(capture.frame);

    if (heard.detector === null) {
      room.push(level);

      if (room.length === CALIBRATION_FRAMES) {
        heard.detector = createInterruptDetector(room);

        post('calibrated');
      }
    }

    if (!capture.isConnected || heard.detector === null) {
      capture.index = 0;
      capture.power = 0;

      return;
    }

    playback.tail = playback.queue.length > 0 ? TAIL_FRAMES : Math.max(0, playback.tail - 1);

    const threshold = heard.detector.readThreshold();
    const isPlaying = playback.tail > 0 && !playback.isDropping;
    const heardLevel = capture.isMuted ? null : level;
    const observed = heard.detector.observe(heardLevel, isPlaying);

    post({
      kind: 'levels',
      mic: Math.round(level),
      threshold: Math.round(threshold),
      output: Math.round(Math.sqrt(capture.power / FRAME) * 32_768),
      queued: playback.queue.length,
      gain: Math.round(playback.gain * 100),
      target: playback.isDropping ? 0 : Math.round(observed.gain * 100),
      detected: observed.detected,
    });

    capture.power = 0;

    takeSpeech(observed.detected, observed.claim);

    if (!playback.isDropping) {
      if (observed.gain === 0 && playback.target !== 0 && playback.queue.length > 0) {
        post('paused');
      }

      fade(observed.gain);
    }

    sendFrame();
  };

  return {
    receive: (order) => {
      match(order)
        .with(P.instanceOf(ArrayBuffer), (sound) => {
          takeSound(playback, new Int16Array(sound));
        })
        .with('ready', () => {
          capture.isConnected = true;
          capture.index = 0;
        })
        .with('reset', () => {
          capture.isConnected = false;
          capture.isInterrupting = false;
          capture.recent = [];
          playback.replacement = null;
          playback.isFinished = false;

          clearReply(playback);

          playback.isDropping = false;
        })
        .with('heard', () => {
          playback.isFinished = false;
          playback.replacement = null;
          playback.isDropping = true;

          fade(0);
        })
        .with('mute', () => {
          capture.isMuted = true;

          capture.frame.fill(0);

          capture.recent = [];
        })
        .with('unmute', () => {
          capture.isMuted = false;
        })
        .with({ kind: 'finished' }, (finished) => {
          playback.isFinished ||= finished.reply === playback.reply;
        })
        .with({ kind: 'response' }, (response) => {
          startReply(playback, response.reply);
        })
        .exhaustive();
    },
    mix: (input, output) => {
      for (let index = 0; index < output.length; index += 1) {
        const value = capture.isMuted ? 0 : (input?.[index] ?? 0);

        capture.frame[capture.index] = Math.min(32_767, Math.max(-32_768, value * 32_768));
        capture.index += 1;

        if (capture.index === FRAME) {
          takeFrame();
        }

        const played = playSample(playback);

        output[index] = played;
        capture.power += played ** 2;
      }

      const isPlaying = playback.queue.length > 0 && playback.gain > 0;

      if (isPlaying !== playback.isPlaying) {
        playback.isPlaying = isPlaying;

        const news = isPlaying ? 'playing' : 'listening';

        post(news);
      }
    },
  };
}

function readLevel(frame: Int16Array): number {
  let sum = 0;

  for (const sample of frame) {
    sum += sample * sample;
  }

  return Math.sqrt(sum / FRAME);
}

function takeSound(playback: Playback, sound: Int16Array): void {
  playback.isFinished = false;

  if (playback.replacement !== null) {
    playback.replacement.push(sound);
  } else if (!playback.isDropping) {
    playback.queue.push(sound);
  }
}

function clearReply(playback: Playback): void {
  playback.queue = playback.replacement ?? [];
  playback.isDropping = playback.replacement === null;
  playback.replacement = null;
  playback.tail = 0;
  playback.last = 0;
  playback.offset = 0;
  playback.gain = 1;
  playback.target = 1;
  playback.step = 0;
}

function startReply(playback: Playback, reply: number): void {
  playback.reply = reply;
  playback.isFinished = false;

  if (playback.isDropping) {
    playback.replacement ??= [];

    if (playback.gain === 0 || (playback.queue.length === 0 && playback.last === 0)) {
      clearReply(playback);
    }
  }
}

function playSample(playback: Playback): number {
  if (playback.step !== 0) {
    playback.gain += playback.step;

    if ((playback.target - playback.gain) * playback.step <= 0) {
      playback.gain = playback.target;
      playback.step = 0;
    }
  }

  if (playback.gain === 0) {
    if (playback.isDropping && (playback.queue.length > 0 || playback.replacement !== null)) {
      clearReply(playback);
    }

    return 0;
  }

  const [samples] = playback.queue;

  if (samples === undefined) {
    // Ease the last sample to silence if the packet ends mid-fade.
    playback.last *= 0.98;

    if (Math.abs(playback.last) < 1e-5) {
      playback.last = 0;
    }

    return playback.gain * playback.last;
  }

  playback.last = (samples[playback.offset] ?? 0) / 32_768;
  playback.offset += 1;

  if (playback.offset === samples.length) {
    playback.queue.shift();

    playback.offset = 0;
  }

  return playback.gain * playback.last;
}

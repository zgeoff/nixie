import type { StartTimer } from '../../../system/utils/start-platform-timer.ts';
import type { CallAudioHandlers, CallBrowser } from '../types.ts';

interface StubAudio extends CallAudioHandlers {
  readonly played: readonly ArrayBuffer[];

  // What the call told the sound, in order: each signal of nixie's, and a reset.
  readonly heard: readonly string[];
  readonly isMuted: () => boolean;
  readonly isClosed: () => boolean;
}

export interface StubCallBrowser {
  readonly browser: CallBrowser;

  // Every sound that the call opened, oldest first.
  readonly audios: readonly StubAudio[];
  readonly isTonePlaying: () => boolean;

  // Every sound from now on fails to open, as in a browser with no audio worklet.
  readonly breakAudio: () => void;
}

// Stands in for the browser's sound, which only a real browser plays.
export function buildStubCallBrowser(startTimer: StartTimer): StubCallBrowser {
  const audios: StubAudio[] = [];
  const state = { tones: 0, isBroken: false };

  return {
    audios,
    isTonePlaying: () => state.tones > 0,
    breakAudio: () => {
      state.isBroken = true;
    },
    browser: {
      startTimer,
      startTone: () => {
        const tone = { isOn: true };

        state.tones += 1;

        return () => {
          state.tones -= tone.isOn ? 1 : 0;
          tone.isOn = false;
        };
      },
      openAudio: (_stream, handlers) => {
        if (state.isBroken) {
          return Promise.reject(new Error('this browser plays no 24 kHz sound'));
        }

        const played: ArrayBuffer[] = [];
        const heard: string[] = [];
        const audio = { isMuted: false, isClosed: false };

        audios.push({
          ...handlers,
          played,
          heard,
          isMuted: () => audio.isMuted,
          isClosed: () => audio.isClosed,
        });

        return Promise.resolve({
          play: (sound) => {
            played.push(sound);
          },
          signal: (signal) => {
            heard.push(signal);
          },
          reset: () => {
            heard.push('reset');
          },
          setMuted: (isMuted) => {
            audio.isMuted = isMuted;
          },
          close: () => {
            audio.isClosed = true;
          },
        });
      },
    },
  };
}

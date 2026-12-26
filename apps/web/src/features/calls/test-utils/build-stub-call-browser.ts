import type { CallAudio, CallAudioHandlers, CallBrowser } from '../types.ts';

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

  // The next sound opens only once the gate that it returns resolves.
  readonly holdAudio: () => PromiseWithResolvers<undefined>;
}

// Stands in for the browser's sound, which only a real browser plays.
export function buildStubCallBrowser(): StubCallBrowser {
  const audios: StubAudio[] = [];
  const state = { tones: 0, isBroken: false };
  const held: { gate: Promise<undefined> } = { gate: Promise.resolve(undefined) };

  return {
    audios,
    isTonePlaying: () => state.tones > 0,
    breakAudio: () => {
      state.isBroken = true;
    },
    holdAudio: () => {
      const gate = Promise.withResolvers<undefined>();

      held.gate = gate.promise;

      return gate;
    },
    browser: {
      startTone: () => {
        const tone = { isOn: true };

        state.tones += 1;

        return () => {
          state.tones -= tone.isOn ? 1 : 0;
          tone.isOn = false;
        };
      },
      openAudio: async (_stream, handlers, limit) => {
        if (state.isBroken) {
          throw new Error('this browser plays no 24 kHz sound');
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

        const opened: CallAudio = {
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
        };

        const aborted = Promise.withResolvers<never>();

        limit.addEventListener(
          'abort',
          () => {
            aborted.reject(new Error('the sound did not open in time'));
          },
          { once: true },
        );

        await Promise.race([held.gate, aborted.promise]);

        return opened;
      },
    },
  };
}

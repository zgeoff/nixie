import type { MixerOrder } from './worklet/create-sound-mixer.ts';

// What the sound does with a signal of nixie's, or null for one that only the page shows.
export function toMixerOrder(signal: string): MixerOrder | null {
  if (signal === 'ready' || signal === 'heard') {
    return signal;
  }

  const parts = /^(?<kind>response|finished):(?<reply>\d+)$/u.exec(signal)?.groups;
  const kind = parts?.['kind'];

  return kind === 'response' || kind === 'finished'
    ? { kind, reply: Number(parts?.['reply']) }
    : null;
}

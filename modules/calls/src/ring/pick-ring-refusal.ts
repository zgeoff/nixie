import type { StartFacts } from '../start/pick-start-refusal';
import { pickStartRefusal } from '../start/pick-start-refusal';

type RingRefusal = 'do_not_disturb' | 'quiet_hours' | 'call_running' | 'no_device';

export interface RingFacts extends StartFacts {
  readonly isDoNotDisturbOn: boolean;

  // whether the ring falls in the quiet hours and the voice config lets no ring through them
  readonly isQuietHeld: boolean;

  // how many devices hold a push subscription; 0 when the server sends no web push
  readonly deviceCount: number;

  // how many calls nixie rang in the last hour
  readonly recentRings: number;

  // the most rings in an hour, from the voice config
  readonly ringsPerHour: number;
}

export type RingStop =
  | { readonly kind: 'refused'; readonly refusal: RingRefusal }

  // a reason the design's refusals leave out, which the model reads as a tool error
  | { readonly kind: 'failed'; readonly message: string };

const startMessages = {
  VOICE_OFF: 'Calls are off. Send a message instead.',
  SPEECH_UNAVAILABLE:
    'Calls cannot connect, because no speech service is set up. Send a message instead.',
  VOICE_PRICE_MISSING:
    'Calls cannot start until voice/voice.yaml sets price_per_minute. Send a message instead.',
  CALL_RUNNING: 'A call is running. Send a message instead.',
  CALL_BUDGET_REACHED: 'The call budget has no room for a minute. Send a message instead.',
} as const;

// The first reason a ring stops, in this order: the design's 4 refusals, the bound on rings in an
// hour, then any other reason a call cannot start. null when nixie may ring.
export function pickRingRefusal(facts: RingFacts): RingStop | null {
  if (facts.isDoNotDisturbOn) {
    return { kind: 'refused', refusal: 'do_not_disturb' };
  }

  if (facts.isQuietHeld) {
    return { kind: 'refused', refusal: 'quiet_hours' };
  }

  if (facts.isCallRunning) {
    return { kind: 'refused', refusal: 'call_running' };
  }

  if (facts.deviceCount === 0) {
    return { kind: 'refused', refusal: 'no_device' };
  }

  if (facts.recentRings >= facts.ringsPerHour) {
    const count = facts.ringsPerHour === 1 ? 'once' : `${String(facts.ringsPerHour)} times`;

    return {
      kind: 'failed',
      message: `You rang ${count} in the last hour, the most you can in an hour. Send a message instead.`,
    };
  }

  const start = pickStartRefusal(facts);

  return start === null ? null : { kind: 'failed', message: startMessages[start] };
}

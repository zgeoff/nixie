import { countRingLeftMs } from '../config/count-ring-left-ms';
import type { VoiceConfig } from '../config/voice-config-schema';
import type { Call } from '../types';
import type { CallEndedBy } from '../utils/call-ended-by';
import { countOwedMinutes } from '../utils/count-owed-minutes';

const connectingLimitMs = 30_000;

// how long a live call with no speech session waits for the device's reconnect request
export const reconnectLimitMs = 30_000;

export type CallMove =
  | { readonly kind: 'end'; readonly callID: string; readonly endedBy: CallEndedBy }
  | { readonly kind: 'wait'; readonly callID: string }
  | { readonly kind: 'charge'; readonly callID: string; readonly minutes: number };

export interface CallFacts {
  readonly nowMs: number;

  // the voice config, whose `ring_seconds` says how long a ring waits for an answer
  readonly voice: Pick<VoiceConfig, 'ring_seconds'> | null;

  // the calls whose speech session this process holds
  readonly sessionCallIDs: ReadonlySet<string>;

  // the calls that wait for a reconnect request, with the time each began to wait
  readonly reconnectSinceMs: ReadonlyMap<string, number>;
}

// An unanswered ring ends as missed at the ring limit, and a connecting call with no connect 30 s
// after its answer as dropped. A live call that lost its session ends as dropped after 30 s with
// no reconnect request, and one that holds its session charges each started minute it has not paid.
export function pickCallMoves(calls: readonly Call[], facts: CallFacts): readonly CallMove[] {
  return calls.flatMap((call): CallMove[] => {
    if (call.state === 'ringing') {
      return countRingLeftMs(facts.voice, call, facts.nowMs) === 0
        ? [{ kind: 'end', callID: call.callID, endedBy: 'missed' }]
        : [];
    }

    if (call.state === 'connecting') {
      return facts.nowMs - (call.answeredAtMs ?? call.startedAtMs) >= connectingLimitMs
        ? [{ kind: 'end', callID: call.callID, endedBy: 'dropped' }]
        : [];
    }

    if (call.state !== 'live' || call.connectedAtMs === null) {
      return [];
    }

    if (!facts.sessionCallIDs.has(call.callID)) {
      const sinceMs = facts.reconnectSinceMs.get(call.callID);

      if (sinceMs === undefined) {
        return [{ kind: 'wait', callID: call.callID }];
      }

      return facts.nowMs - sinceMs >= reconnectLimitMs
        ? [{ kind: 'end', callID: call.callID, endedBy: 'dropped' }]
        : [];
    }

    const owed = countOwedMinutes(call, facts.nowMs);

    return owed > 0 ? [{ kind: 'charge', callID: call.callID, minutes: owed }] : [];
  });
}

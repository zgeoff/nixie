import type { CallState } from '../types';
import type { RingResult } from './types';

export interface UnreachedFacts {
  readonly callID: string;

  // the state of the call once the ring that reached no device tried to end it as missed
  readonly state: CallState;
  readonly isDoNotDisturbOn: boolean;
}

// What the ring answers when its push reached no device. A device that answered first keeps the
// call, so the ring still rings. A ring that ended, by this end or by a decline or a sweep that came
// first, answers why its push reached no device.
export function pickUnreachedRing(facts: UnreachedFacts): RingResult {
  if (facts.state === 'connecting' || facts.state === 'live') {
    return { kind: 'ringing', callID: facts.callID };
  }

  return { kind: 'refused', refusal: facts.isDoNotDisturbOn ? 'do_not_disturb' : 'no_device' };
}

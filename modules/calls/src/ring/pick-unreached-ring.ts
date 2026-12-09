import type { CallState, RingHold } from '../types';
import type { RingResult } from './types';

export interface UnreachedFacts {
  readonly callID: string;

  // the state of the call once the ring that reached no device tried to end it as missed
  readonly state: CallState;

  // why the push held the ring back, or null when it sent to devices that none took
  readonly hold: RingHold | null;
}

// What the ring answers when its push reached no device. A device that answered first keeps the
// call, so the ring still rings. A ring that ended answers do_not_disturb when do not disturb held
// its push, and no_device otherwise.
export function pickUnreachedRing(facts: UnreachedFacts): RingResult {
  if (facts.state === 'connecting' || facts.state === 'live') {
    return { kind: 'ringing', callID: facts.callID };
  }

  return {
    kind: 'refused',
    refusal: facts.hold === 'do_not_disturb' ? 'do_not_disturb' : 'no_device',
  };
}

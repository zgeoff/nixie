import type { StopReason } from '@heynixie/computer-wire';
import { refuseAct } from './refuse-act.ts';
import { toActRefused } from './to-act-refused.ts';

// What the guest would answer to an act that it never does, said before anybody is asked about it.
export function refuseStop(reason: StopReason) {
  const refused = toActRefused({ reason, mayHaveActed: false });

  return refuseAct(refused.reason, refused.message);
}

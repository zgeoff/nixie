import type { AnyOperation } from '../types.ts';
import { defaultLaneSize } from './constants.ts';
import type { LaneUse } from './decide/collect-starts.ts';

// The lane the send goes out in. One that names none goes with the feature's other sends to the same
// service, so a silent service holds up no other. One that can't be worked out does too.
export function resolveLane(
  send: Pick<NonNullable<AnyOperation['send']>, 'lane'> | undefined,
  feature: string,
  intent: { readonly value: unknown } | null,
  firstContact: string | null,
): LaneUse {
  const own = firstContact === null ? ['feature', feature] : ['contact', feature, firstContact];
  const usual: LaneUse = { lane: JSON.stringify(own), atOnce: defaultLaneSize };

  if (send?.lane === undefined || intent === null) {
    return usual;
  }

  try {
    const lane = send.lane(intent.value);
    const name = lane.name;

    const parts =
      typeof name === 'string' ? ['named', feature, name] : ['subject', name.type, name.id];

    return {
      lane: JSON.stringify(parts),

      // A lane that let nothing go would hold its sends for good.
      atOnce: lane.atOnce >= 1 ? lane.atOnce : 1,
    };
  } catch {
    return usual;
  }
}

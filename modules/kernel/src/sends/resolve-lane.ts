import type { AnyOperation } from '../types.ts';
import { defaultLaneSize } from './constants.ts';
import type { LaneUse } from './decide/collect-starts.ts';

// The lane the send goes out in. One that can't be worked out takes the lane of a send that names
// none, so the send still goes.
export function resolveLane(
  send: Pick<NonNullable<AnyOperation['send']>, 'lane'> | undefined,
  feature: string,
  intent: { readonly value: unknown } | null,
): LaneUse {
  const own: LaneUse = { lane: JSON.stringify(['feature', feature]), atOnce: defaultLaneSize };

  if (send?.lane === undefined || intent === null) {
    return own;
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
    return own;
  }
}

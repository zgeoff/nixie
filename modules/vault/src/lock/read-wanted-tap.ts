import { probeActionWantingTap } from '@heynixie/actions';
import type { VaultContext } from '../types';
import type { HeldTap, HeldTaps } from './create-held-taps';

// The held key of an action that still has an attempt to open it for. It drops the key of one that
// a pause, a stop or a close barred, even when the task has resumed since, so every reader of a tap
// sees the same answer whether or not the sweep has run.
export async function readWantedTap(
  context: VaultContext,
  heldTaps: HeldTaps,
  actionID: string,
): Promise<HeldTap | null> {
  const tap = heldTaps.read(actionID);

  if (tap === null) {
    return null;
  }

  const isWanted = await probeActionWantingTap(context.log.writer.db, actionID, tap.sequence);

  if (!isWanted) {
    heldTaps.drop(actionID);
  }

  return isWanted ? tap : null;
}

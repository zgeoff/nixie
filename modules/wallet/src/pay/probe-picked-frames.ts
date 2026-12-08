import type { ScanVerdict } from '@heynixie/connectors/computer';
import type { PayExpectation, PayToolOptions } from './types';

export interface PickedFrames {
  // the origin of each frame that holds a picked card field
  readonly origins: Set<string>;

  // whether the attempt holds the key of the card's lock open, because a tap opened it
  holdsKey: boolean;

  // why the broker cancelled the fill when the guest asked for its pass
  cancel: 'changed' | 'locked' | null;
}

interface PickFacts {
  readonly expectation: PayExpectation;
  readonly picked: PickedFrames;
}

// The last step before the guest types: the origins it picked join the scan's allowed senders, and
// the broker reads the card again. A card changed, forgotten or locked since the decision cancels the
// fill, because only a tap opens a locked card's key.
export async function probePickedFrames(
  options: PayToolOptions,
  facts: PickFacts,
  origins: readonly string[],
): Promise<ScanVerdict> {
  for (const origin of origins) {
    facts.picked.origins.add(origin);
  }

  const current = await options.service.readEntryFacts(facts.expectation.account);

  if (
    current === null ||
    current.state === 'forgotten' ||
    current.version !== facts.expectation.version
  ) {
    facts.picked.cancel = 'changed';

    return { kind: 'refuse', reason: 'the card changed after the decision' };
  }

  if (current.isLocked && !facts.picked.holdsKey) {
    facts.picked.cancel = 'locked';

    return { kind: 'refuse', reason: 'the card was locked after the decision' };
  }

  return { kind: 'pass' };
}

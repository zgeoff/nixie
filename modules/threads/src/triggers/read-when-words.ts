import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, When } from '../types.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { TriggerDeps } from './types.ts';

// What someone waits for, in the words of the feature that offers the trigger, asked as that feature.
// null while nothing offers it, once the match no longer fits, or when the feature has no words for it.
export async function readWhenWords(
  tx: ReadTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  when: When,
  zone: string,
): Promise<string | null> {
  const offer = deps.getKnown().offers.get(when.on);
  const parsed = offer?.trigger.match.safeParse(when.match);

  if (offer === undefined || parsed?.success !== true) {
    return null;
  }

  const match: unknown = parsed.data;
  const options = offer.offering.options;
  const own = offer.offering.getBinding().enterRead(tx.wired);
  const asked = { name: toOfferedName(offer), match };

  // A notice about an old schedule can outlive its wait. Don't describe a forgotten match.
  const copies = await options.readCopies?.(own, asked);

  for (const copy of copies ?? []) {
    if ((await tx.readSubjectState(copy)) === 'erased') {
      return null;
    }
  }

  const words = await options.readMatchWords?.(own, asked, zone);

  return words ?? null;
}

import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, When } from '../types.ts';
import { toOfferedName } from './to-offered-name.ts';
import type { TriggerDeps } from './types.ts';

// What someone waits for, in the words of the feature that offers the trigger, asked as that feature,
// or else the trigger's description. null while nothing offers it, or once the match no longer fits.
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

  const words = await offer.offering.options.readMatchWords?.(
    offer.offering.getBinding().enterRead(tx.wired),
    { name: toOfferedName(offer), match },
    zone,
  );

  return words ?? offer.trigger.description;
}

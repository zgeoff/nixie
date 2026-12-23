import type { KernelContext, KernelWriteTx } from '../kernel-parts.ts';
import type { ContactPlace } from '../places/types.ts';
import type { Ruling } from '../types.ts';
import { REACH_RULED } from './constants.ts';
import type { FeatureWork } from './create-refused-places.ts';

export interface ReachRuling {
  readonly place: ContactPlace;
  readonly ruling: Ruling['kind'];
  readonly reason: string;
}

// Records each ruling that is new for its place or has changed, so a look that finds things as they
// were adds nothing to the log.
export async function writeReachRulings(
  context: Pick<KernelContext, 'fingerprint' | 'read'>,
  write: KernelContext['write'],
  by: FeatureWork,
  rulings: readonly ReachRuling[],
): Promise<void> {
  const keyed = rulings.map((entry) => ({
    ...entry,
    key: buildPlaceKey(context, by, entry.place),
  }));

  const readChanged = async (ktx: Pick<KernelWriteTx, 'db'>) => {
    const rows = await ktx.db
      .selectFrom('kernel_reach_rulings')
      .select(['place', 'ruling'])
      .where('work', '=', by.work)
      .where(
        'place',
        'in',
        keyed.map((entry) => entry.key),
      )
      .execute();

    const known = new Map(rows.map((row) => [row.place, row.ruling]));

    return keyed.filter((entry) => known.get(entry.key) !== entry.ruling);
  };

  if (keyed.length === 0) {
    return;
  }

  // Most looks find nothing new, and a read keeps them out of the write queue.
  const changed = await context.read((ktx) => readChanged(ktx));

  if (changed.length === 0) {
    return;
  }

  await write(async (ktx) => {
    for (const entry of await readChanged(ktx)) {
      await ktx.append({
        kind: REACH_RULED,
        subject: { type: 'kernel.worker', id: ktx.newID() },
        clear: { work: by.work, ruling: entry.ruling, place: entry.key },
        payload: {
          feature: by.feature,
          origin: entry.place.origin,
          within: entry.place.within,
          reason: ktx.scrubText(entry.reason),
        },
      });
    }
  });
}

// The key ring keys the digest, so a stored one can't be matched against guesses of a place.
function buildPlaceKey(
  context: Pick<KernelContext, 'fingerprint'>,
  by: FeatureWork,
  place: ContactPlace,
): string {
  const bytes = new TextEncoder().encode(JSON.stringify([by.feature, place.origin, place.within]));

  return context.fingerprint('kernel.reach', bytes).toHex();
}

import { collectTouched } from '../act/collect-sources.ts';
import { toStoredCredits } from '../act/to-stored-credits.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelContext, KernelWriteTx } from '../kernel-parts.ts';
import type { ContactPlace } from '../places/types.ts';
import type { Ruling, RulingReason } from '../types.ts';
import { REACH_RULED } from './constants.ts';
import type { FeatureWork } from './create-refused-places.ts';

export interface ReachRuling {
  readonly place: ContactPlace;
  readonly ruling: Ruling['kind'];
  readonly reason: string;
  readonly credits: RulingReason['credits'];

  // What the work read the place from, so a forget of it erases the place here too.
  readonly copies: readonly SubjectRef[];
}

interface KeyedRuling extends ReachRuling {
  readonly key: string;
}

// Records each ruling that is new for its place or has changed, so a look that finds things as they
// were adds nothing to the log.
export async function writeReachRulings(
  context: Pick<KernelContext, 'fingerprint' | 'log' | 'read'>,
  write: KernelContext['write'],
  by: FeatureWork,
  rulings: readonly ReachRuling[],
): Promise<void> {
  // Work can name one place twice, which is still one place, read from the sources of both.
  const byKey = new Map<string, KeyedRuling>();

  for (const entry of rulings) {
    const key = buildPlaceKey(context, by, entry.place);
    const copies = [...(byKey.get(key)?.copies ?? []), ...entry.copies];

    byKey.set(key, { ...entry, key, copies });
  }

  const keyed = [...byKey.values()];

  if (keyed.length === 0) {
    return;
  }

  // Most looks find nothing new, and a read keeps them out of the write queue.
  const changed = await context.read((ktx) => readChanged(ktx, by, keyed));

  if (changed.length === 0) {
    return;
  }

  await write(async (ktx) => {
    for (const entry of await readChanged(ktx, by, keyed)) {
      const copies = collectTouched({ reads: entry.copies, writes: [] });

      const isForgotten = await readIsAnyErased(ktx, context.log, copies);

      await ktx.append({
        kind: REACH_RULED,
        subject: { type: 'kernel.worker', id: ktx.newID() },
        references: isForgotten ? [] : copies.map((target) => ({ role: 'copies', target })),
        clear: {
          work: by.work,
          ruling: entry.ruling,
          place: entry.key,
          ...(entry.credits.length === 0 ? {} : { credits: toStoredCredits(entry.credits) }),
        },
        payload: {
          feature: by.feature,

          // What was forgotten since the work read it is kept nowhere.
          origin: isForgotten ? null : entry.place.origin,
          within: isForgotten ? null : entry.place.within,
          reason: isForgotten ? null : ktx.scrubText(entry.reason),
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

async function readChanged(
  ktx: Pick<KernelWriteTx, 'db'>,
  by: FeatureWork,
  keyed: readonly KeyedRuling[],
): Promise<readonly KeyedRuling[]> {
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
}

async function readIsAnyErased(
  ktx: KernelWriteTx,
  log: KernelContext['log'],
  subjects: readonly SubjectRef[],
): Promise<boolean> {
  for (const subject of subjects) {
    const isErased = await log.readIsErased(ktx.tx, subject);

    if (isErased) {
      return true;
    }
  }

  return false;
}

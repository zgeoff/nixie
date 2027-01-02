import { toStoredCredits } from '../act/to-stored-credits.ts';
import type { KernelContext, KernelWriteTx } from '../kernel-parts.ts';
import type { ContactPlace } from '../places/types.ts';
import type { Reach, Ruling, RulingReason } from '../types.ts';
import { REACH_RULED } from './constants.ts';
import type { FeatureWork } from './create-refused-places.ts';

export interface ReachRuling {
  readonly place: ContactPlace;
  readonly scope?: Reach['scope'];
  readonly ruling: Ruling['kind'];
  readonly reason: string;
  readonly credits: RulingReason['credits'];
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
  const byKey = new Map<string, KeyedRuling>();

  for (const entry of rulings) {
    const key = buildPlaceKey(context, by, entry);

    byKey.set(key, { ...entry, key });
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
      await ktx.append({
        kind: REACH_RULED,
        subject: { type: 'kernel.worker', id: ktx.newID() },
        clear: {
          work: by.work,
          ruling: entry.ruling,
          place: entry.key,
          ...(entry.credits.length === 0 ? {} : { credits: toStoredCredits(entry.credits) }),
        },
        payload: {
          feature: by.feature,
          actorID: by.origin?.actor.id ?? null,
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
  entry: ReachRuling,
): string {
  // Preserve the old keys for unscoped work. Two scopes at one site can have
  // different rulings without changing either from one round to the next.
  const place = entry.place;
  const parts = [by.feature, place.origin, place.within];

  const key =
    entry.scope === undefined && by.origin === undefined
      ? parts
      : [...parts, entry.scope, by.origin?.actor.id];

  const bytes = new TextEncoder().encode(JSON.stringify(key));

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

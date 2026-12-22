import type { SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import { SHORT_ID_BYTES, buildShortID } from './build-short-id.ts';

// With 9 of every 10 IDs taken, this many draws all miss about once in 300 billion mints.
const MAX_DRAWS = 256;

// The first event that names a subject gives it its short ID. The writer is single, so the check
// that no other subject holds the drawn ID cannot race.
export async function mintShortID(
  tx: WriteTransaction,
  scope: Pick<FeatureTxScope, 'log' | 'ids' | 'shortIDPrefixes'>,
  subject: SubjectRef,
): Promise<string | null> {
  const prefix = scope.shortIDPrefixes.get(subject.type);

  if (prefix === undefined || (await scope.log.readShortID(tx, subject)) !== null) {
    return null;
  }

  for (let draw = 0; draw < MAX_DRAWS; draw += 1) {
    const candidate = buildShortID(prefix, scope.ids.bytes(SHORT_ID_BYTES));

    if ((await scope.log.resolveShortID(tx, candidate)) === null) {
      return candidate;
    }
  }

  throw new Error(`no free short ID for ${subject.type} after ${MAX_DRAWS} draws`);
}

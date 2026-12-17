import type { SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import { SHORT_ID_BYTES, buildShortID } from './build-short-id.ts';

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

  for (;;) {
    const candidate = buildShortID(prefix, scope.ids.bytes(SHORT_ID_BYTES));

    if ((await scope.log.resolveShortID(tx, candidate)) === null) {
      return candidate;
    }
  }
}

import invariant from 'tiny-invariant';
import type { EventLog, ReadTransaction } from '../core-tier/types.ts';
import { SHORT_ID_BYTES, buildShortID } from '../transactions/build-short-id.ts';
import type { IDSource } from '../types.ts';

export interface ImportShortIDRequest {
  readonly prefix: string;
  readonly count: number;
  readonly ids: Pick<IDSource, 'bytes'>;
}

// An import writes its short IDs itself, so it redraws: it keeps only an ID that no subject in the
// log holds, an erased one included, and that no earlier draw kept. The returned function hands
// them out in order.
export async function mintImportShortIDs(
  tx: ReadTransaction,
  log: Pick<EventLog, 'probeShortIDTaken'>,
  request: ImportShortIDRequest,
): Promise<() => string> {
  const minted = new Set<string>();

  while (minted.size < request.count) {
    const candidate = buildShortID(request.prefix, request.ids.bytes(SHORT_ID_BYTES));

    if (!minted.has(candidate) && !(await log.probeShortIDTaken(tx, candidate))) {
      minted.add(candidate);
    }
  }

  const ordered = minted.values();

  return () => {
    const next = ordered.next();

    invariant(next.done !== true, `more than ${request.count} short IDs were taken`);

    return next.value;
  };
}

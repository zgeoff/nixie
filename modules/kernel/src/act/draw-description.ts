import type { ReadTransaction, SubjectRef } from '../core-tier/types.ts';
import { buildFeatureReadTx } from '../host/build-feature-read-tx.ts';
import { buildTxScope } from '../host/build-tx-scope.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { Question } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { parsePlainData } from './parse-plain-data.ts';
import type { ActDeps } from './types.ts';

export interface DrawnQuestion {
  readonly description: Question['description'];
  readonly expiresAtMs: number | null;

  // The subjects the drawing read, so a forget of one erases the card that shows it.
  readonly reads: readonly SubjectRef[];
}

// Draws what the person answering sees, from the store as it stands. A version digest lets an
// answer prove it saw this drawing; a description that fails to draw is recorded as failed.
export async function drawDescription(
  deps: ActDeps,
  tx: ReadTransaction,
  installed: InstalledOperation,
  value: unknown,
): Promise<DrawnQuestion> {
  const reads: SubjectRef[] = [];

  const ftx = buildFeatureReadTx(
    tx,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: 'kernel',
        nowMs: deps.context.clock.now(),
        reads,
        writes: null,
      },
    ),
  );

  const expiresAtMs = await readExpiry(installed, value, ftx);

  try {
    const description = await installed.operation.describe(value, ftx);

    const plain = parsePlainData(description);

    if (plain.kind === 'invalid') {
      return { description: { kind: 'failed' }, expiresAtMs, reads };
    }

    // A card shows its files, so a forget of one takes the card with it, as for anything it read.
    reads.push(...description.fields.flatMap((field) => ('file' in field ? [field.file] : [])));

    const version = buildInputDigest(
      `${installed.name}#describe`,
      plain.input,
      deps.env.fingerprint,
    );

    return { description: { kind: 'drawn', value: description, version }, expiresAtMs, reads };
  } catch {
    return { description: { kind: 'failed' }, expiresAtMs, reads };
  }
}

async function readExpiry(
  installed: InstalledOperation,
  value: unknown,
  ftx: ReturnType<typeof buildFeatureReadTx>,
): Promise<number | null> {
  try {
    const expiresAtMs = await installed.operation.expiresAtMs?.(value, ftx);

    return expiresAtMs ?? null;
  } catch {
    // An expiry that fails to compute expires the question at once, so no approval outlives it.
    return ftx.nowMs;
  }
}

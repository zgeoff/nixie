import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { Hold } from '../types.ts';
import { collectHolds } from './collect-holds.ts';
import type { HoldFacts } from './collect-holds.ts';
import { EVERYTHING } from './constants.ts';

export async function readHolds(
  ktx: KernelReadTx | KernelWriteTx,
  subjects: readonly SubjectRef[],
): Promise<readonly Hold[]> {
  const facts = await readHoldFacts(ktx);

  return collectHolds(facts, subjects);
}

export async function readHoldFacts(ktx: KernelReadTx | KernelWriteTx): Promise<HoldFacts> {
  const holds = await readHoldRows(ktx);

  if (holds.length === 0) {
    return { holds: [], letThrough: [] };
  }

  const letThrough = await ktx.db.selectFrom('kernel_let_through').selectAll().execute();

  return {
    holds,
    letThrough: letThrough.map((row) => ({ type: row.subject_type, id: row.subject_id })),
  };
}

// Every hold on the store, oldest first, without the subjects let through a pause.
export async function readHoldRows(ktx: KernelReadTx | KernelWriteTx): Promise<readonly Hold[]> {
  const rows = await ktx.db
    .selectFrom('kernel_holds')
    .selectAll()
    .orderBy('since_ms')
    .orderBy('reason')
    .execute();

  return rows.map((row) => ({
    subject: { type: row.subject_type, id: row.subject_id },
    reason: row.reason,
    sinceMs: row.since_ms,
  }));
}

// The copy the store was restored from, or null once the user has resumed nixie since.
export async function readRestoredCopyID(
  ktx: KernelReadTx | KernelWriteTx,
): Promise<string | null> {
  const row = await ktx.db.selectFrom('kernel_restored_from').select('copy_id').executeTakeFirst();

  return row?.copy_id ?? null;
}

// Whether a hold stands on all of nixie, which keeps every worker without runsWhileHeld waiting.
export async function readIsAllHeld(ktx: KernelReadTx | KernelWriteTx): Promise<boolean> {
  const held = await ktx.db
    .selectFrom('kernel_holds')
    .select('reason')
    .where('subject_type', '=', EVERYTHING.type)
    .executeTakeFirst();

  return held !== undefined;
}

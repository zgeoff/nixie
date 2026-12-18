import type { WriteTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { ASKING_MS, SIGN_IN_KINDS } from './constants.ts';
import { readPending } from './read-pending.ts';

// Only notes that the user asked. The worker talks to the provider, so no part of the exchange is in an
// action's record.
export async function writeAsked(tx: WriteTx<ModelsScope>, provider: string): Promise<void> {
  const pending = await readPending(tx, provider);

  // A second press keeps the code that the user may be typing in already.
  if (pending !== null && pending.expiresAtMs > tx.nowMs) {
    return;
  }

  if (pending !== null) {
    await tx.forget({ type: 'models.login', id: pending.subjectID });
  }

  await tx.append({
    kind: SIGN_IN_KINDS.asked,
    subject: tx.newSubject('models.login'),
    clear: { provider, expiresAtMs: tx.nowMs + ASKING_MS },
  });
}

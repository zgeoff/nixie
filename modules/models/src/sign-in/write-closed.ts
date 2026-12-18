import type { WriteTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { readPending } from './read-pending.ts';

// Erases the code and its handle, so neither can finish a sign-in later. Returns false when another
// sign-in began meanwhile, or none waits.
export async function writeClosed(
  tx: WriteTx<ModelsScope>,
  provider: string,
  subjectID: string,
): Promise<boolean> {
  const pending = await readPending(tx, provider);

  if (pending?.subjectID !== subjectID) {
    return false;
  }

  await tx.forget({ type: 'models.login', id: subjectID });

  return true;
}

import type { WriteTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { SIGN_IN_KINDS } from './constants.ts';
import { writeClosed } from './write-closed.ts';

export async function writeFailed(
  tx: WriteTx<ModelsScope>,
  provider: string,
  subjectID: string,
  reason: string,
): Promise<void> {
  const isCurrent = await writeClosed(tx, provider, subjectID);

  if (isCurrent) {
    await tx.append({
      kind: SIGN_IN_KINDS.failed,
      subject: tx.newSubject('models.login'),
      clear: { provider },
      payload: { reason },
    });
  }
}

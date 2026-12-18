import type { WriteTx } from '@heynixie/kernel';
import type { ModelsScope, StartedSignIn } from '../types.ts';
import { SIGN_IN_KINDS } from './constants.ts';
import { writeClosed } from './write-closed.ts';

export async function writeStarted(
  tx: WriteTx<ModelsScope>,
  provider: string,
  subjectID: string,
  started: StartedSignIn,
): Promise<void> {
  const isCurrent = await writeClosed(tx, provider, subjectID);

  if (isCurrent) {
    await tx.append({
      kind: SIGN_IN_KINDS.started,
      subject: tx.newSubject('models.login'),
      clear: { provider, everyMs: started.everyMs, expiresAtMs: tx.nowMs + started.lastsMs },
      payload: { address: started.address, code: started.code, handle: started.handle },
    });
  }
}

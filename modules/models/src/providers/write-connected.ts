import type { ActionID, WriteTx } from '@heynixie/kernel';
import type { ScopedHandle } from '@heynixie/secrets';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';
import type { ModelsScope } from '../types.ts';

interface NewConnection {
  readonly connectionID: string;
  readonly revision: number;
  readonly credential: ScopedHandle;
  readonly ref: string | null;
  readonly key: string;
  readonly actionID: ActionID;
  readonly lastDay?: string | undefined;
  readonly account?: string;
  readonly identity?: string | undefined;
}

export async function writeConnected(tx: WriteTx<ModelsScope>, connection: NewConnection) {
  const put = await connection.credential.put(tx, {
    value: connection.key,
    ...(connection.ref === null ? { label: 'a model account' } : { ref: connection.ref }),
    signedInBy: connection.actionID,
  });

  if (connection.ref !== null) {
    await tx.withdrawQuestions({ type: 'models.connection', id: connection.connectionID });
  }

  await tx.append({
    kind: ACCOUNT_KINDS.activated,
    subject: { type: 'models.connection', id: connection.connectionID },
    clear: {
      ref: put.ref,
      revision: connection.revision + 1,
      actionID: connection.actionID,
      fingerprint: tx.fingerprint(connection.key).slice(0, 8),
      lastDay: connection.lastDay ?? null,
      refusedAtMs: null,
    },
    payload: {
      ...(connection.account === undefined ? {} : { account: connection.account }),
      ...(connection.identity === undefined ? {} : { identity: connection.identity }),
    },
  });
}

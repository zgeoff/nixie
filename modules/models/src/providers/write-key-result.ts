import type { WriteTx } from '@heynixie/kernel';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';
import { readAccount } from '../accounts/read-account.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { readConnection } from './read-connection.ts';

export interface EndedRequest {
  readonly provider: string;
  readonly connectionID?: string;
  readonly grantID?: string;
  readonly startedSeq: number;
  readonly error: string | null;
  readonly cutBy?: string;
}

// A later answer can clear a refusal on the same credential, even after the retry delay.
export async function writeKeyResult<Profile>(
  tx: WriteTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  end: EndedRequest,
): Promise<void> {
  const id = end.connectionID;
  const refused = end.error === 'auth';

  if (id === undefined || (!refused && (end.error !== null || end.cutBy !== undefined))) {
    return;
  }

  const row = await readAccount(tx, id);

  if (
    row === undefined ||
    row.provider !== end.provider ||
    (row.connected_seq ?? 0) > end.startedSeq
  ) {
    return;
  }

  if (!refused && row.refused_at_ms === null) {
    return;
  }

  if (end.grantID !== undefined) {
    const active = await tx.db
      .selectFrom('models_grants')
      .select('grant_id')
      .where('connection_id', '=', id)
      .where('grant_id', '=', end.grantID)
      .executeTakeFirst();

    if (active === undefined) {
      return;
    }
  }

  const connection = await readConnection(tx, id, deps.credentials);

  if (connection.state !== 'connected' && (refused || connection.state !== 'key-refused')) {
    return;
  }

  await tx.append({
    kind: refused ? ACCOUNT_KINDS.refused : ACCOUNT_KINDS.accepted,
    subject: { type: 'models.connection', id },
    clear: {},
  });
}

import type { WriteTx } from '@heynixie/kernel';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { readConnection } from './read-connection.ts';

export interface RefusedRequest {
  readonly provider: string;
  readonly connectionID?: string;
  readonly grantID?: string;
  readonly startedSeq: number;
}

export async function writeKeyRefused<Profile>(
  tx: WriteTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  refused: RefusedRequest,
): Promise<void> {
  if (refused.connectionID === undefined) {
    return;
  }

  if (refused.grantID !== undefined) {
    const active = await tx.db
      .selectFrom('models_grants')
      .select('grant_id')
      .where('connection_id', '=', refused.connectionID)
      .where('grant_id', '=', refused.grantID)
      .executeTakeFirst();

    if (active === undefined) {
      return;
    }
  }

  const connection = await readConnection(tx, refused.connectionID, deps.credentials);

  if (
    connection.state !== 'connected' ||
    connection.row?.provider !== refused.provider ||
    (connection.row.connected_seq ?? 0) > refused.startedSeq
  ) {
    return;
  }

  await tx.append({
    kind: ACCOUNT_KINDS.refused,
    subject: { type: 'models.connection', id: refused.connectionID },
    clear: {},
  });
}

import {
  closeToOlderReaders,
  pauseMigrationVersion,
  spendMigrationVersion,
} from '@heynixie/db/migration';
import type { Transaction } from 'kysely';
import { writeRecordsInTransaction } from '../record/write-records-in-transaction';
import type { Definitions, PauseCause, PauseLog } from '../types';
import { nixiePausedCodec } from './nixie-paused-codec';
import { readPause } from './read-pause';

export interface PauseNixieRequest {
  readonly cause: PauseCause;
  readonly recoveryID: string | null;
  readonly by: string | null;
  readonly definitions: Definitions;
}

export async function pauseNixieInTransaction(
  tx: Transaction<unknown>,
  log: PauseLog,
  request: PauseNixieRequest,
): Promise<void> {
  requireRecoveryIDForRestore(request);

  const pause = await readPause(tx);

  if (pause !== null && request.cause === 'spending') {
    return;
  }

  await writeRecordsInTransaction(tx, log, [
    {
      kind: 'nixie.paused',
      definitions: request.definitions,
      payload: nixiePausedCodec.encode({
        cause: request.cause,
        recoveryID: request.recoveryID,
        by: request.by,
      }),
    },
  ]);

  const reader = request.cause === 'spending' ? spendMigrationVersion : pauseMigrationVersion;

  await closeToOlderReaders(tx, reader);
}

function requireRecoveryIDForRestore(request: PauseNixieRequest): void {
  if (request.cause === 'restore' && request.recoveryID === null) {
    throw new Error('a restore pause needs a recovery ID');
  }

  if (request.cause !== 'restore' && request.recoveryID !== null) {
    throw new Error('only a restore pause takes a recovery ID');
  }
}

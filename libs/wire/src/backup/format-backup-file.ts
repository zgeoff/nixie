import type { BackupFloor } from './backup-floor';
import type { BackupReceipt } from './backup-receipt';
import type { BackupSetManifest } from './backup-set-manifest';
import type { FetchedPair } from './fetched-pair';
import type { RestoreCheckOutcome } from './restore-check-outcome';
import type { RestoreCheckRequest } from './restore-check-request';
import type { RestoreNote } from './restore-note';

export function formatBackupFile(
  value:
    | BackupSetManifest
    | BackupReceipt
    | RestoreNote
    | FetchedPair
    | BackupFloor
    | RestoreCheckRequest
    | RestoreCheckOutcome,
): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

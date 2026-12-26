import type { StageBackupAnswer } from '@heynixie/contract/host';
import { P, match } from 'ts-pattern';
import type { NixieHost } from '../start/open-nixie-host.ts';

export interface StageHost extends Pick<NixieHost, 'recordReceipts'> {
  readonly hostCommands: Pick<NixieHost['hostCommands'], 'act'>;
}

// Asks the host for a backup as the host command, so the rules judge it, and says what came of it in
// the host contract's words. The receipts go first, because a set that the job has just sent would
// still refuse the ask.
export async function runStageOperation(host: StageHost): Promise<StageBackupAnswer> {
  await host.recordReceipts();

  const result = await host.hostCommands.act('backups.stage', {});

  return match(result)
    .returnType<StageBackupAnswer>()
    .with({ kind: 'done' }, () => ({ kind: 'staging' }))
    .with({ kind: 'asked' }, () => ({ kind: 'asked' }))
    .with({ kind: 'refused', refusal: { code: 'off' } }, () => ({
      kind: 'refused',
      reason: 'off',
      detail:
        'backups are off; set NIXIE_BACKUP_DIR, and a NIXIE_BACKUP_EVERY other than off, then start nixie again',
    }))
    .with({ kind: 'refused', refusal: { code: 'set-waits' } }, (refused) => ({
      kind: 'refused',
      reason: 'set-waits',
      detail: `set ${String(refused.refusal.set)} still waits for the backup job; check that the job runs`,
    }))
    .with({ kind: 'refused', refusal: { code: 'restore-waits' } }, () => ({
      kind: 'refused',
      reason: 'restore-waits',
      detail:
        'nixie was restored and waits for you; run nixie resume, or resume it in the web app, first',
    }))
    .with({ kind: 'denied' }, (denied) => ({
      kind: 'refused',
      reason: 'denied',
      detail: denied.reason.text,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      reason: 'failed',
      detail: failed.reason,
    }))
    .with(P._, (other) => {
      throw new Error(`backups.stage answered ${other.kind}`);
    })
    .exhaustive();
}

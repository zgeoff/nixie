import { resumeWarning } from '@heynixie/backup-set/resume-warning';
import type { StageBackupAnswer } from '@heynixie/contract/host';
import { P, match } from 'ts-pattern';
import type { NixieHost } from '../start/open-nixie-host.ts';

// Asks the host for a backup as the host command, so the rules judge it, and says what came of it in
// the host contract's words.
export async function runStageOperation(
  hostCommands: Pick<NixieHost['hostCommands'], 'act'>,
): Promise<StageBackupAnswer> {
  const result = await hostCommands.act('backups.stage', {});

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
      detail: `nixie was restored and waits for you; run nixie resume, or resume it in the web app, first. ${resumeWarning.text}`,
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

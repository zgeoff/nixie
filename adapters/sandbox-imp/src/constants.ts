// The label that names an imp's sandbox ID, so an operator can tell which imps are nixie's.
export const SANDBOX_ID_LABEL = 'nixie-sandbox';

// The longest nixie waits, as it starts on impd, for a call that impd answers from memory. An impd that
// hangs then holds up a start no longer than this.
export const START_CALL_LIMIT_MS = 5000;

// impd's client names no setting or version that adds the backup opt-out, so the refusal names the
// feature as impd reports it.
export const BACKUP_OPT_OUT_REFUSAL =
  'impd does not offer features.backupOptOut, so it cannot leave a sandbox out of its backups and nixie holds no sandbox. Run nixie on an impd that offers features.backupOptOut.';

// The sandboxes service's imps carry a label key of their own, which the older imp sandboxes never
// list or remove by, so neither touches the other's imps. Its value is the sandbox ID.
export const SANDBOX_ID_LABEL = 'nixie-sandbox';

// impd's client names no setting or version that adds the backup opt-out, so the refusal names the
// feature as impd reports it.
export const BACKUP_OPT_OUT_REFUSAL =
  'impd does not offer features.backupOptOut, so it cannot leave a sandbox out of its backups and nixie holds no sandbox. Run nixie on an impd that offers features.backupOptOut.';

// Beside the store's real path, the fresh copy whose keys a restore joins, and the store the restore
// builds before it swaps it into place. A restore removes both, unless a kill cuts it short.
export const RESTORE_KEYS_SUFFIX = '.restore-keys';
export const RESTORING_SUFFIX = '.restoring';

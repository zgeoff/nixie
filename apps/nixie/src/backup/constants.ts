// Beside the store's real path, the fresh copy whose keys a restore joins, and the store the restore
// builds before it swaps it into place. A restore removes both, unless a kill cuts it short.
export const RESTORE_KEYS_SUFFIX = '.restore-keys';
export const RESTORING_SUFFIX = '.restoring';

// Inside a backup's folder, the copy of the folder that the files' sealed bytes live in, when the
// distribution keeps them outside the store.
export const BACKUP_FILES_FOLDER = 'files';

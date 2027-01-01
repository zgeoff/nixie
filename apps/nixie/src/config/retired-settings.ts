const SCHEDULED_BACKUPS_STOPPED =
  'scheduled backups have stopped, because nixie no longer makes or ships them: set up a job in your deployment that uses nixie backup --to <folder> and copies the folder off this machine, then remove this setting';

const JOB_PASSWORD = 'it belongs to a backup job of an earlier release, and nixie must not hold it';

const HEARTBEAT_PER_THREAD =
  'each thread now has a heartbeat of its own: set Heartbeat under Options in the thread, then remove this setting';

// What to do about each setting that only an earlier release read, by the variable that held it.
export const RETIRED_SETTINGS: Readonly<Record<string, string>> = {
  NIXIE_BACKUP_DIR: SCHEDULED_BACKUPS_STOPPED,
  NIXIE_BACKUP_EVERY: SCHEDULED_BACKUPS_STOPPED,
  NIXIE_BACKUP_DATA_PASSWORD: JOB_PASSWORD,
  NIXIE_BACKUP_KEY_PASSWORD: JOB_PASSWORD,
  NIXIE_WAKE_AFTER: HEARTBEAT_PER_THREAD,
};

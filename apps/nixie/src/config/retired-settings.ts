const SCHEDULED_BACKUPS_STOPPED =
  'scheduled backups have stopped, because nixie no longer makes or ships them: set up a job in your deployment that uses nixie backup --to <folder> and copies the folder off this machine, then remove this setting';

const JOB_PASSWORD = 'it belongs to a backup job of an earlier release, and nixie must not hold it';

const HEARTBEAT_PER_THREAD =
  'has been replaced by a heartbeat on each thread: remove this setting, start nixie, then set Heartbeat under Options in the thread';

// What to do about each setting that only an earlier release read, by the variable that held it.
export const RETIRED_SETTINGS: Readonly<Record<string, string>> = {
  NIXIE_BACKUP_DIR: SCHEDULED_BACKUPS_STOPPED,
  NIXIE_BACKUP_EVERY: SCHEDULED_BACKUPS_STOPPED,
  NIXIE_BACKUP_DATA_PASSWORD: JOB_PASSWORD,
  NIXIE_BACKUP_KEY_PASSWORD: JOB_PASSWORD,
  NIXIE_WAKE_AFTER: HEARTBEAT_PER_THREAD,
};

// The retired settings that stop nixie, because a start without one would silently drop what it did.
// The others only warn.
export const REFUSED_SETTINGS: ReadonlySet<string> = new Set(['NIXIE_WAKE_AFTER']);

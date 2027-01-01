const HEARTBEAT_PER_THREAD =
  'each thread now has a heartbeat of its own: set Heartbeat under Options in the thread, then remove this setting';

// What to do about each setting that only an earlier release read, by the variable that held it.
export const RETIRED_SETTINGS: Readonly<Record<string, string>> = {
  NIXIE_WAKE_AFTER: HEARTBEAT_PER_THREAD,
};

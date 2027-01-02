const HEARTBEAT_PER_THREAD =
  'each thread now has a heartbeat of its own: set Heartbeat under Options in the thread, then remove this setting';

// What to do about each setting that only an earlier release read, by the variable that held it.
export const RETIRED_SETTINGS: Readonly<Record<string, string>> = {
  NIXIE_WAKE_AFTER: HEARTBEAT_PER_THREAD,
  NIXIE_GOOGLE_BREAK_NOTICE:
    'nixie now tells of a broken Google account until it works again, so remove this setting',
};

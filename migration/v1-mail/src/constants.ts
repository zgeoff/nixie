// The feature that holds the imported mail, and whose digests name its Message-IDs.
export const MAIL_FEATURE = 'mail';

// v1's tables of its waits for mail and texts.
export const WAIT_TABLES = [
  'wake_rules',
  'wake_rule_windows',
  'wake_held',
  'wake_arrival_cleanup',
] as const;

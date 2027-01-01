export const DAMAGED_DETAIL =
  "the installation's record of its actors is damaged; restore the store from a backup";

export const KEY_REFUSAL = {
  kind: 'refused',
  reason: 'key',
  detail: 'the root key is not the one this log was made with',
} as const;

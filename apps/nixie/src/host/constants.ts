// The operations behind the host commands, for when no browser can sign in. The host socket runs no
// other by name.
export const HOST_ACTIONS = [
  'kernel.pause',
  'kernel.resume',
  'threads.read-restored',
  'tasks.list',
  'tasks.stop',
  'tasks.raise-limits',
  'spending.read',
  'spending.list-charges',
  'devices.list',
  'devices.rename',
  'devices.list-passkeys',
  'devices.revoke-passkey',
  'places.list',
  'places.mark',
  'places.remove',
] as const;

// A backup of a large store runs long while vacuum into copies it, so a host that answered its ping
// gets this long to finish one before the command stops waiting.
export const HOST_BACKUP_TIMEOUT_MS = 30 * 60 * 1000;

// An export opens every event of the log, so a long log takes minutes.
export const HOST_EXPORT_TIMEOUT_MS = 30 * 60 * 1000;

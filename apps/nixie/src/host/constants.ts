// A socket left by a host that is gone, or a host that has stopped answering, can hang a request
// instead of refusing it.
export const HOST_ANSWER_TIMEOUT_MS = 3000;

// A backup of a large store runs long while vacuum into copies it, so a host that answered its ping
// gets this long to finish one before the command stops waiting.
export const HOST_BACKUP_TIMEOUT_MS = 30 * 60 * 1000;

// An export opens every event of the log, so a long log takes minutes.
export const HOST_EXPORT_TIMEOUT_MS = 30 * 60 * 1000;

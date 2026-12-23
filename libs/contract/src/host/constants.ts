// A socket left by a host that is gone, or a host that has stopped answering, can hang a request
// instead of refusing it.
export const HOST_ANSWER_TIMEOUT_MS = 3000;

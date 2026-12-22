export const SANDBOXES_SERVICE = 'sandboxes';

// The worker that asks for the runtime again while its host is down, and its name in a failure.
export const HOST_WORKER_NAME = 'host';
export const SANDBOX_HOST_WORKER = `${SANDBOXES_SERVICE}.${HOST_WORKER_NAME}`;
export const SANDBOX_SUBJECT_TYPE = 'sandboxes.sandbox';

// The records of a sandbox's life. began is its create, and gone its destroy.
export const SANDBOX_KINDS = {
  began: 'sandboxes.began',
  ready: 'sandboxes.ready',
  slept: 'sandboxes.slept',
  woken: 'sandboxes.woken',
  leaving: 'sandboxes.leaving',
  gone: 'sandboxes.gone',
} as const;

// The longest the service waits for the runtime to make, wake, put to sleep or
// destroy a sandbox.
export const RUNTIME_WAIT_MS = 120_000;

// How long a disposable sandbox whose destroy failed waits before the next try, holding its slot.
export const DESTROY_RETRY_MS = 60_000;

// How long a persistent sandbox with nothing to carry over stays once nobody opens it.
export const UNUSED_MS = 24 * 60 * 60 * 1000;

// How long nixie waits between two tries to reach a sandbox host that is down. The wait doubles from
// the first to the longest.
export const HOST_FIRST_WAIT_MS = 1000;
export const HOST_LONGEST_WAIT_MS = 30_000;

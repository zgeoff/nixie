export const SANDBOXES_SERVICE = 'sandboxes';

// The worker that asks the sandbox host whether it still answers, and its name in a failure.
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

// How often nixie asks a sandbox host that answers whether it still does, and how long it waits for
// that answer. Together they show a host that went away within a minute.
export const PING_EVERY_MS = 55_000;
export const PING_LIMIT_MS = 5000;

// How long nixie waits before it asks the host again to take an image that the host refused, and the
// longest one try may take, because the host may pull the image.
export const IMAGE_RETRY_MS = 60_000;
export const IMAGE_LIMIT_MS = 60 * 60 * 1000;

// The longest the service waits for a guest's count of memory kills before the sandbox sleeps or goes.
export const MEMORY_READ_LIMIT_MS = 2000;

export const SANDBOXES_SERVICE = 'sandboxes';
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

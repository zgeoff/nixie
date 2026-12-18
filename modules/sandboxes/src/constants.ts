export const SANDBOXES_SERVICE = 'sandboxes';
export const SANDBOX_SUBJECT_TYPE = 'sandboxes.sandbox';

export const SANDBOX_KINDS = {
  began: 'sandboxes.began',
  ready: 'sandboxes.ready',
  leaving: 'sandboxes.leaving',
  gone: 'sandboxes.gone',
} as const;

// The longest the service waits for the runtime to make or destroy a sandbox.
export const RUNTIME_WAIT_MS = 120_000;

// How long a kept sandbox with nothing to carry over stays once nobody opens it.
export const UNUSED_MS = 24 * 60 * 60 * 1000;

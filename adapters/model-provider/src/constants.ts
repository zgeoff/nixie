export { CREDENTIAL_STAND_IN } from '@heynixie/wire';
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

// What each model guest's sandbox gets. v1 ran its guests in the same.
export const MODEL_GUEST_LIMITS = { vcpus: 1, memoryMiB: 512, diskMiB: 4096 } as const;

// Where a sandbox holds the guest script.
export const MODEL_GUEST_PATH = '/tmp/model-guest.js';

import type { DeviceEventKind } from './types.ts';

export const DEVICE_EVENT_KINDS = [
  'devices.code-issued',
  'devices.code-replaced',
  'devices.enrolled',
  'devices.token-replaced',
  'devices.used',
  'devices.revoked',
] as const satisfies readonly DeviceEventKind[];

export const SESSION_SUBJECT_TYPE = 'device-session';
export const CODE_SUBJECT_TYPE = 'enrolment-code';

// v1's numbers: a code works for 15 minutes, and a session lapses after 30 days unused.
export const CODE_LIFETIME_MS = 15 * 60 * 1000;
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

// A session records its use at most once an hour, so a busy client writes few events.
export const USED_INTERVAL_MS = 60 * 60 * 1000;

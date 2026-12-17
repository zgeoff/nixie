import { isRecord } from '@zgeoff/std';
import type { ArmedTimer } from '../types.ts';

// Both fields set, or both null.
export function parseArmedTimer(value: unknown): ArmedTimer | null {
  if (!isRecord(value)) {
    return null;
  }

  const key = value['key'];
  const dueAtMs = value['dueAtMs'];

  if (key === null && dueAtMs === null) {
    return { key, dueAtMs };
  }

  return typeof key === 'string' && key !== '' && typeof dueAtMs === 'number'
    ? { key, dueAtMs }
    : null;
}

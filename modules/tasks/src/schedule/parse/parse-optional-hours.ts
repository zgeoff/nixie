import { isRecord } from '@zgeoff/std';
import type { Parsed } from '../../types.ts';
import type { Hours } from '../types.ts';
import { findUnknownKey } from './find-unknown-key.ts';
import { parseClockTime } from './parse-clock-time.ts';
import { toInvalid } from './to-invalid.ts';

const HOURS_KEYS = ['from', 'until'] as const;

export function parseOptionalHours(value: unknown, path: string): Parsed<Hours | undefined> {
  if (value === undefined) {
    return { kind: 'valid', input: undefined };
  }

  if (!isRecord(value) || findUnknownKey(value, HOURS_KEYS) !== null) {
    return toInvalid(`set ${path} to { from, until }`);
  }

  const from = parseClockTime(value['from']);
  const until = parseClockTime(value['until']);

  if (from === null || until === null) {
    return toInvalid(`set ${path}.from and ${path}.until to times, HH:MM, 24-hour`);
  }

  return { kind: 'valid', input: { from, until } };
}

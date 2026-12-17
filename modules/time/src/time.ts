import { operation } from '@heynixie/core';
import { buildTimeReading } from './build-time-reading.ts';
import { isTimeZone } from './is-time-zone.ts';
import type { Time, TimeNowInput, TimeNowOutput, TimeOptions } from './types.ts';

// The time now, in UTC and in the owner's zone, for a model that has no clock of its own.
export function time(options: TimeOptions): Time {
  if (!isTimeZone(options.ownerZone)) {
    throw new RangeError(
      `set ownerZone to an IANA zone, such as Australia/Sydney: ${options.ownerZone}`,
    );
  }

  return {
    name: 'time',
    operations: {
      'time.now': operation<TimeNowInput, TimeNowOutput>({
        parse: parseNoInput,
        run: (tx) => buildTimeReading(tx.nowMs, options.ownerZone),
      }),
    },
  };
}

function parseNoInput(input: unknown) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an empty object' } as const;
  }

  const unknown = Object.keys(input).at(0);

  return unknown === undefined
    ? ({ kind: 'valid', input: {} } as const)
    : ({ kind: 'invalid', issue: `remove ${unknown}; time.now takes no input` } as const);
}

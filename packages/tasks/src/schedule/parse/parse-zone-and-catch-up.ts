import type { Parsed } from '@heynixie/core';
import { isOneOf } from '@zgeoff/std';
import { isTimeZone } from '../../zone/is-time-zone.ts';
import type { CatchUp } from '../types.ts';
import { toInvalid } from './to-invalid.ts';

interface ZoneAndCatchUp {
  readonly zone: string;
  readonly catchUp: CatchUp;
}

const CATCH_UPS = ['once', 'skip'] as const;

// Fills zone with owner and catchUp with once.
export function parseZoneAndCatchUp(
  value: Readonly<Record<string, unknown>>,
): Parsed<ZoneAndCatchUp> {
  const zone = value['zone'] ?? 'owner';
  const catchUp = value['catchUp'] ?? 'once';

  if (typeof zone !== 'string' || (zone !== 'owner' && !isTimeZone(zone))) {
    return toInvalid('set zone to owner or an IANA zone, such as Australia/Sydney');
  }

  if (typeof catchUp !== 'string' || !isOneOf(catchUp, CATCH_UPS)) {
    return toInvalid('set catchUp to once or skip');
  }

  return { kind: 'valid', input: { zone, catchUp } };
}

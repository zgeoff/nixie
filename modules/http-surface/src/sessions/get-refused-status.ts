import { match } from 'ts-pattern';
import type { SignIn } from '../types.ts';

// The status of a request that only an open session may make, when none came with it.
export function getRefusedStatus(kind: Exclude<SignIn['kind'], 'signed-in'> | 'locked'): number {
  return match(kind)
    .with('signed-out', () => 401)
    .with('reader', () => 403)
    .with('locked', () => 423)
    .with('stopped', 'failed', () => 503)
    .exhaustive();
}

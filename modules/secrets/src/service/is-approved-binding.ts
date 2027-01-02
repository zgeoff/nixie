import { isDeepStrictEqual } from 'node:util';
import type { Sites } from '../types.ts';
import { isReleaseMatch } from './is-release-match.ts';

export function isApprovedBinding(approved: Sites | null, installed: Sites): boolean {
  return (
    approved !== null &&
    (isDeepStrictEqual(approved, installed) || isReleaseMatch(installed, approved))
  );
}

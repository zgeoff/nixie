import { isDeepStrictEqual } from 'node:util';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { Sites } from '../types.ts';
import { isReleaseMatch } from './is-release-match.ts';

export function pickApprovedSites(approved: Sites | null, installed: Sites | undefined): Sites {
  if (
    approved === null ||
    installed === undefined ||
    !(isDeepStrictEqual(approved, installed) || isReleaseMatch(installed, approved))
  ) {
    throw new SecretRefusedError('Approve this use of the account before sending a request.', {
      why: approved === null ? 'missing' : 'not-allowed',
    });
  }

  return installed;
}

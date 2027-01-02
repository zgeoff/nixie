import { SecretRefusedError } from '../secret-refused-error.ts';
import type { Sites } from '../types.ts';
import { isApprovedBinding } from './is-approved-binding.ts';

export function pickApprovedSites(approved: Sites | null, installed: Sites | undefined): Sites {
  if (installed === undefined || !isApprovedBinding(approved, installed)) {
    throw new SecretRefusedError('Approve this use of the account before sending a request.', {
      why: approved === null ? 'missing' : 'not-allowed',
    });
  }

  return installed;
}

import type { WriteTx } from '@heynixie/core';
import { normalizeEnrolmentCode } from './normalize-enrolment-code.ts';

// Each kind of secret gets its own prefix, so a code, a token and an action ID never share a
// fingerprint.
export function digestCode(tx: WriteTx, code: string): string {
  return tx.fingerprint(`code:${normalizeEnrolmentCode(code)}`);
}

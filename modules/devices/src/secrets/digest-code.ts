import { normalizeEnrolmentCode } from './normalize-enrolment-code.ts';
import type { DigestTx } from './types.ts';

// Each kind of secret gets its own prefix, so a code, a token and an action ID never share a
// fingerprint.
export function digestCode(tx: DigestTx, code: string): string {
  return tx.fingerprint(`code:${normalizeEnrolmentCode(code)}`);
}

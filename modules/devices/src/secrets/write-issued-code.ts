import type { WriteTx } from '@heynixie/core';
import { CODE_LIFETIME_MS, CODE_SUBJECT_TYPE } from '../constants.ts';
import { createSecret } from './create-secret.ts';
import { digestCode } from './digest-code.ts';

interface CodeDraft {
  readonly issuedBy: string | null;
  readonly actionDigest: string | null;
}

// Issues a code that works once, for 15 minutes. Only its fingerprint is stored.
export function writeIssuedCode(
  tx: WriteTx,
  draft: CodeDraft,
): { readonly kind: 'issued'; readonly code: string; readonly expiresAtMs: number } {
  const code = createSecret('enrolment-code');
  const expiresAtMs = tx.nowMs + CODE_LIFETIME_MS;

  tx.append({
    kind: 'devices.code-issued',
    subject: { type: CODE_SUBJECT_TYPE, id: tx.newID() },
    payload: {
      codeDigest: digestCode(tx, code),
      expiresAtMs,
      issuedBy: draft.issuedBy,
      actionDigest: draft.actionDigest,
    },
  });

  return { kind: 'issued', code, expiresAtMs };
}

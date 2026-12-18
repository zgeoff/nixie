import type { WriteTx } from '@heynixie/kernel';
import { CODE_LIFETIME_MS, CODE_SUBJECT_TYPE } from '../constants.ts';
import type { DeviceScope } from '../types.ts';
import { createSecret } from './create-secret.ts';
import { digestCode } from './digest-code.ts';

interface CodeDraft {
  readonly sessionKind: string;
  readonly issuedBy: string | null;
  readonly actionDigest: string | null;
}

// Issues a code that works once, for 15 minutes. Only its fingerprint is stored.
export async function writeIssuedCode(tx: WriteTx<DeviceScope>, draft: CodeDraft) {
  const code = createSecret('enrolment-code');
  const expiresAtMs = tx.nowMs + CODE_LIFETIME_MS;

  await tx.append({
    kind: 'devices.code-issued',
    subject: tx.newSubject(CODE_SUBJECT_TYPE),
    payload: {
      codeDigest: digestCode(tx, code),
      expiresAtMs,
      sessionKind: draft.sessionKind,
      issuedBy: draft.issuedBy,
      actionDigest: draft.actionDigest,
    },
  });

  return { kind: 'issued' as const, code, expiresAtMs };
}

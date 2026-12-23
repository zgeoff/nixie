import type { WriteTx } from '@heynixie/kernel';
import { CODE_LIFETIME_MS, CODE_SUBJECT_TYPE } from '../constants.ts';
import type { DeviceScope } from '../types.ts';
import { createSecret } from './create-secret.ts';
import { digestCode } from './digest-code.ts';

interface CodeDraft {
  readonly issuedBy: string | null;
  readonly actionDigest: string | null;
  readonly sessionKind: string;

  // The session that asked for the code, or null for a code from the host.
  readonly issuedOn: string | null;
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
      issuedBy: draft.issuedBy,
      actionDigest: draft.actionDigest,
      sessionKind: draft.sessionKind,
      ...(draft.issuedOn === null ? {} : { issuedOn: draft.issuedOn }),
    },
  });

  return { kind: 'issued' as const, code, expiresAtMs };
}

import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { CODE_SUBJECT_TYPE } from '../constants.ts';
import { parseIssueCodeInput } from '../inputs/parse-issue-code-input.ts';
import { createSecret } from '../secrets/create-secret.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { digestCode } from '../secrets/digest-code.ts';
import { writeIssuedCode } from '../secrets/write-issued-code.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readAction } from '../state/read-action.ts';
import { readCode } from '../state/read-code.ts';
import { readSession } from '../state/read-session.ts';
import type { ActionRow, IssueCodeInput, IssuedCode } from '../types.ts';

// A live session asks for a code that enrols one more device. A retry of the same action answers a
// new code that replaces the first and keeps its expiry, so only the code the client last saw works.
export function buildIssueCode(): Operation<IssueCodeInput, IssuedCode> {
  return operation<IssueCodeInput, IssuedCode>({
    parse: parseIssueCodeInput,
    run(tx, input) {
      const caller = readSession(tx, 'session_id', input.callerSessionID);

      if (caller === undefined || !isSessionLive(caller, tx.nowMs)) {
        return { kind: 'caller-not-live' };
      }

      const actionDigest = digestAction(tx, input.clientActionID);
      const earlier = readAction(tx, actionDigest);

      if (earlier === undefined) {
        return writeIssuedCode(tx, { issuedBy: caller.session_id, actionDigest });
      }

      return writeReplacedCode(tx, earlier, caller.session_id);
    },
  });
}

function writeReplacedCode(tx: WriteTx, earlier: ActionRow, callerSessionID: string): IssuedCode {
  if (earlier.procedure !== 'issue-code' || earlier.input_key !== callerSessionID) {
    return { kind: 'reused' };
  }

  const code = readCode(tx, 'code_id', earlier.subject_id);

  if (code === undefined || code.used_by !== null || code.expires_at_ms <= tx.nowMs) {
    return { kind: 'reused' };
  }

  const fresh = createSecret('enrolment-code');

  tx.append({
    kind: 'devices.code-replaced',
    subject: { type: CODE_SUBJECT_TYPE, id: code.code_id },
    payload: { codeDigest: digestCode(tx, fresh) },
  });

  return { kind: 'issued', code: fresh, expiresAtMs: code.expires_at_ms };
}

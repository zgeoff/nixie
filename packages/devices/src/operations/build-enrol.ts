import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { parseEnrolInput } from '../inputs/parse-enrol-input.ts';
import { createSecret } from '../secrets/create-secret.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { digestCode } from '../secrets/digest-code.ts';
import { digestToken } from '../secrets/digest-token.ts';
import { normalizeEnrolmentCode } from '../secrets/normalize-enrolment-code.ts';
import { readAction } from '../state/read-action.ts';
import { readCode } from '../state/read-code.ts';
import { readSession } from '../state/read-session.ts';
import type { ActionRow, EnrolInput, Enrolled } from '../types.ts';

// Claims a code for a new session. A retry with the same action ID and input answers the same
// session with a fresh token that replaces the first, while the code has not lapsed.
export function buildEnrol(): Operation<EnrolInput, Enrolled> {
  return operation<EnrolInput, Enrolled>({
    parse: parseEnrolInput,
    run(tx, input) {
      const actionDigest = digestAction(tx, input.clientActionID);

      const inputDigest = tx.fingerprint(
        `enrol:${JSON.stringify([normalizeEnrolmentCode(input.code), input.deviceName])}`,
      );

      const earlier = readAction(tx, actionDigest);

      if (earlier !== undefined) {
        return writeRetriedEnrolment(tx, earlier, inputDigest);
      }

      const code = readCode(tx, 'code_digest', digestCode(tx, input.code));

      if (code === undefined || code.used_by !== null || code.expires_at_ms <= tx.nowMs) {
        return { kind: 'invalid-code' };
      }

      const sessionID = tx.newID();
      const token = createSecret('session-token');

      tx.append({
        kind: 'devices.enrolled',
        subject: { type: SESSION_SUBJECT_TYPE, id: sessionID },
        payload: {
          codeID: code.code_id,
          deviceName: input.deviceName,
          tokenDigest: digestToken(tx, token),
          actionDigest,
          inputDigest,
        },
      });

      return { kind: 'enrolled', sessionID, token };
    },
  });
}

function writeRetriedEnrolment(tx: WriteTx, earlier: ActionRow, inputDigest: string): Enrolled {
  if (earlier.procedure !== 'enrol' || earlier.input_key !== inputDigest) {
    return { kind: 'reused' };
  }

  const session = readSession(tx, 'session_id', earlier.subject_id);
  const code = session === undefined ? undefined : readCode(tx, 'code_id', session.code_id);

  if (
    session === undefined ||
    session.revoked_at_ms !== null ||
    code === undefined ||
    code.expires_at_ms <= tx.nowMs
  ) {
    return { kind: 'invalid-code' };
  }

  const token = createSecret('session-token');

  tx.append({
    kind: 'devices.token-replaced',
    subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
    payload: { tokenDigest: digestToken(tx, token) },
  });

  return { kind: 'enrolled', sessionID: session.session_id, token };
}

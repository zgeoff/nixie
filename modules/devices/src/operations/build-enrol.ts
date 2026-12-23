import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { SESSION_IMPACT, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { createSecret } from '../secrets/create-secret.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { digestCode } from '../secrets/digest-code.ts';
import { digestToken } from '../secrets/digest-token.ts';
import { normalizeEnrolmentCode } from '../secrets/normalize-enrolment-code.ts';
import type { SessionKinds } from '../session-kinds/resolve-session-kinds.ts';
import { isCodeOpen } from '../state/is-code-open.ts';
import { readAction } from '../state/read-action.ts';
import { readCode } from '../state/read-code.ts';
import { readSession } from '../state/read-session.ts';
import type { ActionRow, DeviceKit, DeviceScope } from '../types.ts';

const output = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('enrolled'), sessionID: z.string(), token: z.string() }),
  z.object({ kind: z.literal('invalid-code') }),
  z.object({ kind: z.literal('reused') }),
]);

// Claims a code for a new session. A retry with the same action ID and input answers the same
// session with a fresh token that replaces the first, while the code has not lapsed.
export function buildEnrol(kit: DeviceKit, kinds: SessionKinds) {
  return kit.operation({
    description:
      'Signs a device in with an enrolment code and returns its session and token. A retry with the same clientActionID and input answers the same session with a new token.',
    input: deviceInputs.enrol,
    content: ['code', 'deviceName'],
    output,
    secret: { input: ['code'], output: ['token'] },
    impact: () => SESSION_IMPACT,
    describe: () => ({ sentence: 'Sign in a device with an enrolment code', fields: [] }),
    apply: async (tx, input) => {
      const actionDigest = digestAction(tx, input.clientActionID);

      const inputDigest = tx.fingerprint(
        `enrol:${JSON.stringify([normalizeEnrolmentCode(input.code), input.deviceName])}`,
      );

      const earlier = await readAction(tx, actionDigest);

      if (earlier !== undefined) {
        const retried = await writeRetriedEnrolment(tx, earlier, inputDigest);

        return done(retried);
      }

      const code = await readCode(tx, 'code_digest', digestCode(tx, input.code));

      if (code === undefined || !isCodeOpen(code, tx.nowMs)) {
        return done({ kind: 'invalid-code' as const });
      }

      const sessionKind = kinds.findKind(code.session_kind)?.name;

      // The distribution dropped the kind, or gave it to a fixed token, since the code was made.
      if (sessionKind === undefined || !kinds.byCode.includes(sessionKind)) {
        return done({ kind: 'invalid-code' as const });
      }

      const session = tx.newSubject(SESSION_SUBJECT_TYPE);
      const token = createSecret('session-token');

      await tx.append({
        kind: 'devices.enrolled',
        subject: session,
        payload: {
          codeID: code.code_id,
          deviceName: input.deviceName,
          tokenDigest: digestToken(tx, token),
          actionDigest,
          inputDigest,
          sessionKind,
          ...(code.issued_on === null ? {} : { issuedOn: code.issued_on }),
        },
      });

      return done({ kind: 'enrolled' as const, sessionID: session.id, token });
    },
  });
}

type Enrolled = z.infer<typeof output>;

async function writeRetriedEnrolment(
  tx: ApplyTx<DeviceScope, NoIntent>,
  earlier: ActionRow,
  inputDigest: string,
): Promise<Enrolled> {
  if (earlier.procedure !== 'enrol' || earlier.input_key !== inputDigest) {
    return { kind: 'reused' };
  }

  const session = await readSession(tx, 'session_id', earlier.subject_id);

  const code = session === undefined ? undefined : await readCode(tx, 'code_id', session.code_id);

  if (
    session === undefined ||
    session.revoked_at_ms !== null ||
    code === undefined ||
    code.ended_at_ms !== null ||
    code.expires_at_ms <= tx.nowMs
  ) {
    return { kind: 'invalid-code' };
  }

  const token = createSecret('session-token');

  await tx.append({
    kind: 'devices.token-replaced',
    subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
    payload: { tokenDigest: digestToken(tx, token) },
  });

  return { kind: 'enrolled', sessionID: session.session_id, token };
}

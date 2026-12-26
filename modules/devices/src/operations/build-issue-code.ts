import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_IMPACT, CODE_SUBJECT_TYPE } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { findCauseSession } from '../life/find-cause-session.ts';
import { createSecret } from '../secrets/create-secret.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { digestCode } from '../secrets/digest-code.ts';
import { writeIssuedCode } from '../secrets/write-issued-code.ts';
import type { SessionKinds } from '../session-kinds/resolve-session-kinds.ts';
import { isCodeOpen } from '../state/is-code-open.ts';
import { readAction } from '../state/read-action.ts';
import { readCode } from '../state/read-code.ts';
import { readSession } from '../state/read-session.ts';
import type { ActionRow, DeviceKit, DeviceScope } from '../types.ts';
import { issuedCodeOutput } from './issued-code-output.ts';

const output = z.discriminatedUnion('kind', [
  issuedCodeOutput,
  z.object({ kind: z.literal('reused') }),
]);

const refusal = z.object({ kind: z.literal('wrong-session') });

// A signed-in browser asks for a code that enrols one more device. A retry on the same browser
// answers a new code that replaces the first and keeps its expiry, so only the code the client last
// saw works.
export function buildIssueCode(kit: DeviceKit, kinds: SessionKinds) {
  return kit.operation({
    description:
      'Issues a code that enrols one more device within 15 minutes. A retry with the same clientActionID replaces the code and keeps its expiry.',
    input: deviceInputs.issueCode(kinds),
    output,
    refusal,
    describeRefusal: () =>
      `Only a signed-in ${kinds.first.name} can make a code for one more device.`,
    secret: { output: ['code'] },
    impact: () => CODE_IMPACT,
    describe: () => ({ sentence: 'Issue a code that signs in one more device', fields: [] }),
    apply: async (tx, input) => {
      const sessionID = findCauseSession(tx.action.cause);

      const session =
        sessionID === null ? undefined : await readSession(tx, 'session_id', sessionID);

      if (session === undefined || kinds.findKind(session.session_kind) !== kinds.first) {
        return refuse({ kind: 'wrong-session' });
      }

      // The session is part of the digest, so two browsers that send the same ID get two codes.
      const actionDigest = digestAction(
        tx,
        JSON.stringify([session.session_id, input.clientActionID]),
      );

      const sessionKind = input.sessionKind ?? kinds.first.name;

      const earlier = await readAction(tx, actionDigest);

      const issued =
        earlier === undefined
          ? await writeIssuedCode(tx, {
              issuedBy: tx.action.actor.id,
              actionDigest,
              sessionKind,
              issuedOn: session.session_id,
            })
          : await writeReplacedCode(tx, earlier, sessionKind);

      return done(issued);
    },
  });
}

type IssuedCode = z.infer<typeof output>;

async function writeReplacedCode(
  tx: ApplyTx<DeviceScope, NoIntent>,
  earlier: ActionRow,
  sessionKind: string,
): Promise<IssuedCode> {
  const code = await readCode(tx, 'code_id', earlier.subject_id);

  if (code === undefined || code.session_kind !== sessionKind || !isCodeOpen(code, tx.nowMs)) {
    return { kind: 'reused' };
  }

  const fresh = createSecret('enrolment-code');

  await tx.append({
    kind: 'devices.code-replaced',
    subject: { type: CODE_SUBJECT_TYPE, id: code.code_id },
    copies: [],
    payload: { codeDigest: digestCode(tx, fresh) },
  });

  return { kind: 'issued', code: fresh, expiresAtMs: code.expires_at_ms };
}

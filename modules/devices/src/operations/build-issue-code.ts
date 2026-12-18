import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_IMPACT, CODE_SUBJECT_TYPE } from '../constants.ts';
import { buildIssueCodeInput } from '../inputs/build-issue-code-input.ts';
import { createSecret } from '../secrets/create-secret.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { digestCode } from '../secrets/digest-code.ts';
import { writeIssuedCode } from '../secrets/write-issued-code.ts';
import { readAction } from '../state/read-action.ts';
import { readCode } from '../state/read-code.ts';
import type { ActionRow, DeviceKit, DeviceScope, DevicesOptions } from '../types.ts';
import { issuedCodeOutput } from './issued-code-output.ts';

const output = z.discriminatedUnion('kind', [
  issuedCodeOutput,
  z.object({ kind: z.literal('reused') }),
]);

// A signed-in device asks for a code that enrols one more device. A retry of the same action answers
// a new code that replaces the first and keeps its expiry, so only the code the client last saw works.
export function buildIssueCode(kit: DeviceKit, sessionKinds: DevicesOptions['sessionKinds']) {
  return kit.operation({
    description:
      'Issues a code that enrols one more device within 15 minutes. A retry with the same clientActionID replaces the code and keeps its expiry.',
    input: buildIssueCodeInput(sessionKinds),
    output,
    secret: { output: ['code'] },
    impact: () => CODE_IMPACT,
    describe: () => ({ sentence: 'Issue a code that signs in one more device', fields: [] }),
    apply: async (tx, input) => {
      const actionDigest = digestAction(tx, input.clientActionID);

      const earlier = await readAction(tx, actionDigest);

      const actorID = tx.action.actor.id;

      const issued =
        earlier === undefined
          ? await writeIssuedCode(tx, {
              sessionKind: input.kind ?? sessionKinds[0],
              issuedBy: actorID,
              actionDigest,
            })
          : await writeReplacedCode(tx, earlier, actorID);

      return done(issued);
    },
  });
}

type IssuedCode = z.infer<typeof output>;

async function writeReplacedCode(
  tx: ApplyTx<DeviceScope, NoIntent>,
  earlier: ActionRow,
  actorID: string,
): Promise<IssuedCode> {
  if (earlier.procedure !== 'issue-code' || earlier.input_key !== actorID) {
    return { kind: 'reused' };
  }

  const code = await readCode(tx, 'code_id', earlier.subject_id);

  if (code === undefined || code.used_by !== null || code.expires_at_ms <= tx.nowMs) {
    return { kind: 'reused' };
  }

  const fresh = createSecret('enrolment-code');

  await tx.append({
    kind: 'devices.code-replaced',
    subject: { type: CODE_SUBJECT_TYPE, id: code.code_id },
    payload: { codeDigest: digestCode(tx, fresh) },
  });

  return { kind: 'issued', code: fresh, expiresAtMs: code.expires_at_ms };
}

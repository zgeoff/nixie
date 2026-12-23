import { done } from '@heynixie/kernel';
import { CODE_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { writeIssuedCode } from '../secrets/write-issued-code.ts';
import type { SessionKinds } from '../session-kinds/resolve-session-kinds.ts';
import type { DeviceKit } from '../types.ts';
import { issuedCodeOutput } from './issued-code-output.ts';

// The operator's way back in, as v1's host command: a code issued whether or not a device has a live
// session, so an owner who lost every device can enrol a new one. Give it only to a caller on the
// host, never to one that answers the network.
export function buildIssueOperatorCode(kit: DeviceKit, kinds: SessionKinds) {
  return kit.operation({
    description:
      'Issues an enrolment code whether or not a device has a live session, for the operator on the host.',
    input: deviceInputs.issueOperatorCode(kinds),
    output: issuedCodeOutput,
    secret: { output: ['code'] },
    impact: () => CODE_IMPACT,
    describe: () => ({ sentence: "Issue the operator's enrolment code", fields: [] }),
    apply: async (tx, input) => {
      const issued = await writeIssuedCode(tx, {
        issuedBy: null,
        actionDigest: null,
        sessionKind: input.sessionKind ?? kinds.first.name,
        issuedOn: null,
      });

      return done(issued);
    },
  });
}

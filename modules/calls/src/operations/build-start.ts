import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { readStartRefusal } from '../refusals/read-start-refusal.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';
import { writeCallOpened } from './write-call-opened.ts';

const refusal = z.discriminatedUnion('kind', [
  CALL_REFUSALS.notConnected,
  CALL_REFUSALS.callRunning,
  CALL_REFUSALS.unknownThread,
  CALL_REFUSALS.noAgent,
  CALL_REFUSALS.chooseAgent,
  CALL_REFUSALS.unknownAgent,
  CALL_REFUSALS.noThread,
]);

interface StartInput {
  readonly tabID: string;
  readonly threadID: string;
  readonly agentID?: string;
}

export function buildStart(
  parts: CallParts,
): Operation<
  CallsScope,
  StartInput,
  z.infer<typeof CALL_FIELDS.openedCall>,
  z.infer<typeof refusal>
> {
  const input = z.strictObject({
    tabID: CALL_FIELDS.tabID,
    threadID: field.id(parts.options.threadSubjectType).describe('The thread to call.'),
    agentID: field
      .id(parts.options.agentSubjectType)
      .exactOptional()
      .describe('The agent to talk with. Leave it out when one agent is in the thread.'),
  });

  return {
    description: 'Starts a call with an agent of a thread, which this tab carries.',
    input,
    content: [],
    output: CALL_FIELDS.openedCall,
    refusal,
    describeRefusal: describeCallRefusal,
    impact: () => CALL_IMPACTS.changes,
    describe: () => ({ sentence: 'Call a thread', fields: [] }),
    apply: async (tx, given) => {
      const refused = await readStartRefusal(tx);

      if (refused !== null) {
        return refuse(refused);
      }

      const parent = await parts.options.resolveCallParent(tx.wired, {
        startedBy: 'you',
        threadID: given.threadID,
        ...(given.agentID === undefined ? {} : { agentID: given.agentID }),
      });

      if (parent.kind !== 'found') {
        return refuse(parent);
      }

      const call = await writeCallOpened(tx, parts, {
        startedBy: 'you',
        parent,
        sessionID: parts.options.pickSessionID(tx.action.cause),
        tabID: given.tabID,
        rungBy: null,
        ringEndsAtMs: null,
      });

      await parts.messages.deliver(tx.wired, call.threadID, 'opening', {
        key: `${call.callID}/opening`,
        value: {},

        wake: true,
      });

      return done(call);
    },
  };
}

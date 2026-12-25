import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import { isCallThreadID } from '../state/is-call-thread-id.ts';
import { toCallID } from '../state/to-call-id.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({});
const output = z.object({ note: z.string() });

// Only a call holds it. The call ends once the goodbye has played, unless the user speaks.
export function buildGoodbye(
  parts: Pick<CallParts, 'goodbyes'>,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>> {
  return {
    description:
      'Ends the call once your goodbye has played. Use it when {{ owner.name }} asks you to hang up or says they are done. Say goodbye after the tool returns. If {{ owner.name }} speaks during your goodbye or within two seconds afterward, the call stays open.',
    toolName: 'calls_goodbye',
    input,
    content: [],
    output,
    impact: () => CALL_IMPACTS.settles,
    describe: () => ({ sentence: 'End the call after a goodbye', fields: [] }),
    apply: (tx) => {
      const threadID = findAskingThread(tx.action.cause);

      if (threadID !== null && isCallThreadID(threadID)) {
        tx.afterCommit(() => {
          parts.goodbyes.add(toCallID(threadID));
        });
      }

      return done({ note: 'Say goodbye now. The call will end unless the caller interrupts.' });
    },
  };
}

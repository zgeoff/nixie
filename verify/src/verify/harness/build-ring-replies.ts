import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type RingScript = Pick<z.output<typeof controlRoutes.addReply.input>, 'callRing' | 'callBrief'>;

// A ring, then words passed to the call that the conversation last heard of.
export function buildRingReplies(script: RingScript): ScriptedReply[] {
  const brief = script.callBrief;

  return [
    ...(script.callRing === undefined
      ? []
      : [{ toolUse: { name: 'calls_ring', input: { reason: script.callRing } } }]),
    ...(brief === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'calls_brief',
              input: (body: ScriptedBody) => ({ callID: getLastCallID(body), text: brief }),
            },
          },
        ]),
  ];
}

const ringResult = z.object({ callID: z.string() });
const textBlock = z.object({ type: z.literal('text'), text: z.string() });

function getLastCallID(body: ScriptedBody): string {
  const messages = body.messages ?? [];
  const uses = messages.filter((message) => message.role === 'assistant');
  let callID: string | undefined;

  for (const message of messages) {
    if (message.role !== 'user') {
      continue;
    }

    const blocks =
      typeof message.content === 'string'
        ? [{ type: 'text', text: message.content }]
        : (z.array(z.unknown()).safeParse(message.content).data ?? []);

    for (const block of blocks) {
      const text = textBlock.safeParse(block).data?.text;

      if (text === undefined) {
        const result = collectToolResults(
          { messages: [...uses, { role: 'user', content: [block] }] },
          'calls_ring',
        ).at(-1);

        if (result !== undefined) {
          callID = ringResult.safeParse(result.value).data?.callID;
        }

        continue;
      }

      for (const notice of text.matchAll(
        /^<system-message type="call" [^\n]*>\n[^\n]*?\bcall,? (?<callID>cal_[a-z0-9]+)\b/gmu,
      )) {
        callID = notice.groups?.['callID'] ?? callID;
      }
    }
  }

  invariant(callID !== undefined, 'the request names no call');

  return callID;
}

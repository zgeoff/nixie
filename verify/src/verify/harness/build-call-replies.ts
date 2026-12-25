import invariant from 'tiny-invariant';
import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type CallScript = Pick<z.output<typeof controlRoutes.addReply.input>, 'callRing' | 'callBrief'>;

// A ring, then words passed to the call that the conversation last heard of.
export function buildCallReplies(script: CallScript): ScriptedReply[] {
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

function getLastCallID(body: ScriptedBody): string {
  const callID = JSON.stringify(body.messages ?? [])
    .match(/\bcal_[a-z0-9]+/gu)
    ?.at(-1);

  invariant(callID !== undefined, 'the request names no call');

  return callID;
}

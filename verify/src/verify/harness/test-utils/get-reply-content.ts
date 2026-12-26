import invariant from 'tiny-invariant';
import type { ScriptedBody, ScriptedReply } from '../types.ts';

// The text of a reply, or the call it makes when it answers the request.
export function getReplyContent(reply: ScriptedReply | undefined, body: ScriptedBody) {
  invariant(reply !== undefined, 'the reply is queued');

  if ('text' in reply) {
    return reply.text;
  }

  const input = reply.toolUse.input;

  return { name: reply.toolUse.name, input: typeof input === 'function' ? input(body) : input };
}

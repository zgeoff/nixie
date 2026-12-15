import type { ScriptedModelRequest } from '@heynixie/testing';
import { isConversationTurn } from './is-conversation-turn';

// Whether a model request is the conversation's turn that rings: its last message that is not the
// SDK's system note can also be a search result that loads the deferred call.ring tool.
export function isRingTurn(body: NonNullable<ScriptedModelRequest['body']>): boolean {
  const lastTurn = body.messages?.findLast((message) => message.role !== 'system') ?? null;
  const last = JSON.stringify(lastTurn);

  return (
    isConversationTurn(body) &&
    (last.includes('Ring me') ||
      last.includes('ringing') ||
      last.includes('"tool_name":"mcp__nixie__call_ring"'))
  );
}

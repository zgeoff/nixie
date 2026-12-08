import type { ScriptedModelRequest } from '@heynixie/testing';
import { isConversationTurn } from './is-conversation-turn';

// Whether a model request is the conversation's turn that rings: its last message is a request that
// starts "Ring me", or the result of call.ring, which says the call is ringing.
export function isRingTurn(body: NonNullable<ScriptedModelRequest['body']>): boolean {
  const last = JSON.stringify(body.messages?.at(-1) ?? null);

  return isConversationTurn(body) && (last.includes('Ring me') || last.includes('ringing'));
}

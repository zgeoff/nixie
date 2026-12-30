import type { InputOf } from '@heynixie/contract';
import type { WrittenMessage } from '../../../system/unsent/build-message-send.ts';
import { buildMessageInput } from './build-message-input.ts';

export function buildCreateInput(message: WrittenMessage): InputOf<'conversation.create-thread'> {
  const agentID = message.fields?.['agentID'];
  const model = message.fields?.['model'];

  return {
    ...buildMessageInput(message),
    ...(typeof agentID === 'string' && agentID !== '' ? { agentID } : {}),
    ...(typeof model === 'string' && model !== '' ? { model } : {}),
  };
}

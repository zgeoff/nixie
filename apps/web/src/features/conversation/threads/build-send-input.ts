import type { InputOf } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import type { WrittenMessage } from '../../../system/unsent/build-message-send.ts';
import { buildMessageInput } from './build-message-input.ts';

export function buildSendInput(message: WrittenMessage): InputOf<'conversation.send'> {
  const threadID = message.about?.id;
  const membershipVersion = message.fields?.['membershipVersion'];

  invariant(
    threadID !== undefined && typeof membershipVersion === 'number',
    'A send has its thread and the membership you saw.',
  );

  return { ...buildMessageInput(message), threadID, membershipVersion };
}

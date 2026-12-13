import invariant from 'tiny-invariant';
import type { RegisteredTool } from '../types';
import { buildMessage } from './build-message';
import type { Settled } from './types';

export function buildAskMessage(
  shortID: string | null,
  tool: RegisteredTool | null,
  cause: string | null = null,
): Settled {
  invariant(shortID !== null && shortID !== '', 'an ask wrote an action proposal');

  if (tool?.definition.declaration.effects.includes('coding_start') === true) {
    const result = {
      state: 'awaiting_approval',
      proposalID: shortID,
      ...(cause === null ? {} : { message: cause }),
    };

    return {
      outcome: 'queued',
      actionID: null,
      sources: {
        state: 'owner_data',
        proposalID: 'owner_data',
        ...(cause === null ? {} : { message: 'owner_data' as const }),
      },
      content: result,
      reply: { kind: 'typed', result, images: [] },
    };
  }

  const waiting = `Waiting for approval as \`${shortID}\`. You can keep working; you will hear the answer in your inbox.`;
  const text = cause === null ? waiting : `${waiting} ${cause}`;

  return buildMessage('queued', text, { isError: false });
}

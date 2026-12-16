// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Actor } from '@heynixie/core';
import { apiImplementer } from '../api-implementer.ts';
import type { LiveHub } from '../live/create-live-hub.ts';
import { readDone } from '../read-done.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';
import { PORT_SCHEMAS } from './port-schemas.ts';
import { toContractMessage } from './to-contract-message.ts';

const DEFAULT_PAGE = 50;

export function createConversationProcedures(ports: APIPorts, hub: LiveHub) {
  return {
    // A backward page asks for one message more than it returns, to learn whether one is earlier.
    read: apiImplementer.conversation.read.handler(async (options) => {
      const input = options.input;
      const context = options.context;
      const errors = options.errors;
      const owner = requireOwner(context, errors);
      const limit = input.limit ?? DEFAULT_PAGE;
      const isForward = input.after !== undefined;
      const cursor = pickReadCursor(input, limit);
      const cursorID = input.after ?? input.before;

      if (cursorID !== undefined) {
        const found = await ports.callAs(owner)('conversation.read', { messageID: cursorID });

        if (PORT_SCHEMAS.messages.parse(readDone(found, errors)).length === 0) {
          throw errors.NOT_FOUND();
        }
      }

      const read = await ports.callAs(owner)('conversation.read', cursor);

      const messages = PORT_SCHEMAS.messages.parse(readDone(read, errors));
      const hasEarlier = isForward || messages.length > limit;
      const page = isForward ? messages : messages.slice(-limit);

      return {
        messages: page.map((message) => toContractMessage(message, ports.actors())),
        hasEarlier,
      };
    }),

    send: apiImplementer.conversation.send.handler(async (options) => {
      const input = options.input;
      const context = options.context;
      const errors = options.errors;
      const owner = requireOwner(context, errors);

      const posted = await ports.callAs(owner)('conversation.post', {
        text: input.text,
        key: input.clientMessageID,
      });

      const value = PORT_SCHEMAS.posted.parse(readDone(posted, errors));

      if (value.repeat === 'other-text') {
        throw errors.CLIENT_ACTION_ID_REUSED();
      }

      hub.wake();

      return { messageID: value.messageID, duplicate: value.repeat === 'same-text' };
    }),

    forget: apiImplementer.conversation.forget.handler(async (options) => {
      const input = options.input;
      const context = options.context;
      const errors = options.errors;
      const owner = requireOwner(context, errors);

      const forgot = await ports.callAs(owner)('conversation.forget', {
        messageID: input.messageID,
      });

      const value = PORT_SCHEMAS.forgotten.parse(readDone(forgot, errors));

      if (value.kind === 'not-found') {
        throw errors.NOT_FOUND();
      }

      if (value.kind === 'forgotten') {
        hub.send({ kind: 'forgotten', messageID: input.messageID });
      }

      return { state: value.kind, sources: value.kind === 'forgotten' ? value.sources : [] };
    }),

    interrupt: apiImplementer.conversation.interrupt.handler(async (options) => {
      const context = options.context;
      const errors = options.errors;
      const owner: Actor = requireOwner(context, errors);

      const interrupted = await ports.callAs(owner)('loop.interrupt', { threadID: ports.threadID });

      return { state: PORT_SCHEMAS.interrupted.parse(readDone(interrupted, errors)).kind };
    }),
  };
}

interface ReadPage {
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}

function pickReadCursor(input: ReadPage, limit: number): object {
  if (input.after !== undefined) {
    return { afterMessageID: input.after, limit };
  }

  if (input.before !== undefined) {
    return { beforeMessageID: input.before, limit: limit + 1 };
  }

  return { newest: true, limit: limit + 1 };
}

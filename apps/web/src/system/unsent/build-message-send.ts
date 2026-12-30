import type { InputOf, NixieClient, OperationName } from '@heynixie/contract';
import { readDone } from '../act/read-done.ts';
import type { SubjectRef } from '../modules/types.ts';
import type { MessageFields, PastedSpan } from './types.ts';

// What you wrote, as the operation that posts it takes it.
export interface WrittenMessage {
  readonly about: SubjectRef | null;
  readonly fields?: MessageFields;
  readonly text: string;
  readonly pasted: readonly PastedSpan[];

  // the ID of each file, once nixie holds its bytes
  readonly files: readonly string[];
  readonly zone: string;
  readonly writtenAtMs: number;
}

// One operation that posts what you write. post answers its value. Both throw how a post ended that
// posted nothing.
export interface MessageSend {
  readonly operation: string;
  readonly post: (
    client: NixieClient,
    message: WrittenMessage,
    clientActionID: string,
  ) => Promise<unknown>;

  // null when nixie never began to post it
  readonly readPosted: (
    client: NixieClient,
    clientActionID: string,
  ) => Promise<{ readonly value: unknown } | 'forgotten' | null>;
}

// Names the operation that posts the messages you write on a module's page, and says how it takes
// one. The browser keeps the message, so the input is built again after a reload.
export function buildMessageSend<Name extends OperationName>(
  operation: Name,
  toInput: (message: WrittenMessage) => InputOf<Name>,
): MessageSend {
  return {
    operation,
    post: async (client, message, clientActionID) => {
      const result = await client.act(operation, toInput(message), { clientActionID });

      return readDone(operation, result);
    },
    readPosted: async (client, clientActionID) => {
      // oxlint-disable-next-line unicorn/no-array-method-this-argument, unicorn/no-array-callback-reference -- the client's find asks nixie, and is no array's
      const result = await client.find(operation, clientActionID);

      return result === null ? null : { value: readDone(operation, result) };
    },
  };
}

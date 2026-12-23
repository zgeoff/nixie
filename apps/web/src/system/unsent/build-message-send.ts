import type { InputOf, NixieClient, OperationName } from '@heynixie/contract';
import { readDone } from '../act/read-done.ts';
import type { SubjectRef } from '../modules/types.ts';

// What you wrote, as the operation that posts it takes it.
export interface WrittenMessage {
  readonly about: SubjectRef | null;
  readonly text: string;

  // the ID of each file, once nixie holds its bytes
  readonly files: readonly string[];
  readonly zone: string;

  // null when the browser no longer knows
  readonly writtenAtMs: number | null;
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

  // Whether nixie posted the message under the ID. false when nixie never began to.
  readonly readPosted: (client: NixieClient, clientActionID: string) => Promise<boolean>;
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

      if (result === null) {
        return false;
      }

      readDone(operation, result);

      return true;
    },
  };
}

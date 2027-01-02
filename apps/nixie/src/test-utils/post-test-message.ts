import { field } from '@heynixie/kernel';
import { readTestThread } from './read-test-thread.ts';
import type { TestClient } from './types.ts';

export interface TestMessage {
  readonly message: string;
  readonly files?: readonly string[];
  readonly pasted?: readonly {
    readonly start: number;
    readonly end: number;
    readonly source: 'pasted' | 'dropped';
  }[];
  readonly zone?: string;
  readonly writtenAtMs?: number;
}

// Writes to the thread that last had a message, as the user's page does, and opens one with the
// message while there is none.
export async function postTestMessage(
  client: TestClient,
  message: TestMessage,
  options: { readonly clientActionID?: string } = {},
) {
  const thread = await readTestThread(client);

  const { files, pasted, ...words } = message;
  const marks = pasted === undefined ? {} : { pasted: [...pasted] };

  const place =
    thread === null
      ? null
      : { threadID: thread.threadID, membershipVersion: thread.membershipVersion };

  if ('find' in client) {
    const input = { ...words, ...marks, ...(files === undefined ? {} : { files: [...files] }) };

    return place === null
      ? client.act('conversation.create-thread', input, options)
      : client.act('conversation.send', { ...input, ...place }, options);
  }

  const input = {
    ...words,
    ...marks,
    ...(files === undefined ? {} : { files: files.map((id) => field.file().parse(id)) }),
  };

  return place === null
    ? client.act('conversation.create-thread', input)
    : client.act('conversation.send', { ...input, ...place });
}

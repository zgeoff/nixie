import type { ContractClient } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import { sendClientMessage } from './send-client-message';
import type { InProcessNixie } from './start-in-process-nixie';

export interface ApprovedItem {
  readonly itemID: string;
  readonly text: string;
}

// Saves each text through the conversation, citing the message that asked for it. The starter rules
// allow a memory write, so each item applies at once.
export async function createApprovedItems(
  nixie: Pick<InProcessNixie, 'guest'>,
  client: Pick<ContractClient, 'conversation' | 'memory'>,
  texts: readonly [string, ...string[]],
): Promise<readonly [ApprovedItem, ...ApprovedItem[]]> {
  nixie.guest.addReplies({ text: 'Ready.' });

  const asked = await sendClientMessage(
    client,
    { text: 'Note a few things down for me.' },
    'Ready.',
  );

  const message = asked.find((record) => record.kind === 'owner_message');

  invariant(message, 'the log holds the message that asked for the notes');

  nixie.guest.addReplies(
    ...texts.map((text) => ({
      toolUse: {
        name: 'memory.remember',
        input: { gist: 'a gist', topic: 'a topic', text, eventIDs: [String(message.sequence)] },
      },
    })),
    { text: 'Noted them down.' },
  );

  await sendClientMessage(client, { text: 'Go ahead.' }, 'Noted them down.');

  const listed = await client.memory.listItems({ state: 'active' });

  const toItem = (text: string): ApprovedItem => {
    const found = listed.items.find((item) => item.text === text);

    invariant(found, 'the memory holds the item that was saved');

    return { itemID: found.itemID, text };
  };

  const [first, ...rest] = texts;

  return [toItem(first), ...rest.map((text) => toItem(text))];
}

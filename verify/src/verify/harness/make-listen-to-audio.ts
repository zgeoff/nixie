import type { ContractClient } from '@heynixie/contract';
import { buildMP3Bytes } from '@heynixie/testing';
import type { ReplyQueue } from './run-device-show';

export interface ListenInput {
  readonly step: 'drop' | 'follow-up';
  readonly question: string;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly text: string;
}

// Returns the function that queues the turn in which the model listens to the audio file, then
// sends the owner's message. The first message holds a 60 second MP3. The follow-up names that file
// again, with no new drop.
export function makeListenToAudio(client: ContractClient, model: ReplyQueue) {
  // the sequence of the owner message that holds the dropped file, once it is sent
  const dropped = { eventID: 0 };

  return (listen: ListenInput) => runListen(client, model, listen, dropped);
}

interface DroppedAudio {
  eventID: number;
}

async function runListen(
  client: ContractClient,
  model: ReplyQueue,
  listen: ListenInput,
  dropped: DroppedAudio,
): Promise<number> {
  const sent = Promise.withResolvers<void>();

  // the first reply waits for the message's record, which names the file by its sequence
  model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__listen',
        input: () => ({
          audio: { eventID: String(dropped.eventID), number: 1 },
          question: listen.question,
          ...(listen.from === undefined ? {} : { from: listen.from }),
          ...(listen.to === undefined ? {} : { to: listen.to }),
        }),
      },
      gate: sent.promise,
    },
    { text: listen.text },
  );

  const isDrop = listen.step === 'drop';

  const answer = await client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    ...(isDrop
      ? { audio: [new File([buildMP3Bytes(60)], 'harbour.mp3', { type: 'audio/mpeg' })] }
      : {}),
    spans: [],
    text: isDrop ? 'What is in this recording?' : 'And what happens in the second half?',
    thread: 'conversation',
  });

  if (isDrop) {
    dropped.eventID = answer.sequence;
  }

  sent.resolve();

  return 2;
}

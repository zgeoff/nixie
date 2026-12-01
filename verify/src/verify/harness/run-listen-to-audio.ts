import type { ContractClient } from '@heynixie/contract';
import { buildMP3Bytes } from '@heynixie/testing';
import { findDroppedAudioEventID } from './find-dropped-audio-event-id';
import type { ReplyQueue } from './run-device-show';

export interface ListenInput {
  readonly step: 'drop' | 'follow-up';
  readonly question: string;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly text: string;
}

// Queues the turn in which the model listens to the audio file, then sends the owner's message. The
// model names the file by the event ID that it reads beside the file's <dropped-audio> marker, so a
// marker that never reaches the model fails the call.
export async function runListenToAudio(
  client: ContractClient,
  model: ReplyQueue,
  listen: ListenInput,
): Promise<number> {
  model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__listen',
        input: (body) => ({
          audio: { eventID: findDroppedAudioEventID(body) ?? '', number: 1 },
          question: listen.question,
          ...(listen.from === undefined ? {} : { from: listen.from }),
          ...(listen.to === undefined ? {} : { to: listen.to }),
        }),
      },
    },
    { text: listen.text },
  );

  const isDrop = listen.step === 'drop';

  await client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    ...(isDrop
      ? { audio: [new File([buildMP3Bytes(60)], 'harbour.mp3', { type: 'audio/mpeg' })] }
      : {}),
    spans: [],
    text: isDrop ? 'What is in this recording?' : 'And what happens in the second half?',
    thread: 'conversation',
  });

  return 2;
}

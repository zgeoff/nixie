import { findDroppedAudioEventID } from './find-dropped-audio-event-id';
import type { ReplyQueue } from './run-device-show';

export interface ListenInput {
  readonly question: string;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly text: string;
}

// Queues the turn in which the model listens to the audio file that the owner's next message
// carries. The model names the file by the event ID that it reads beside the file's
// <dropped-audio> marker, so a marker that never reaches the model fails the call.
export function runListenToAudio(model: ReplyQueue, listen: ListenInput): number {
  model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__audio_listen',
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

  return 2;
}

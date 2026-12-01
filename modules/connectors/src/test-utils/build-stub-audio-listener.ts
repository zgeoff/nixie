import type { AudioListenReply, AudioListenRequest, AudioListener } from '../types';

type StubListenReply = (
  request: AudioListenRequest,
) => Promise<AudioListenReply> | AudioListenReply;

export interface StubAudioListener extends AudioListener {
  // every request the listener got, oldest first
  readonly requests: readonly AudioListenRequest[];

  // answers each later request as the function says, in place of a fixed answer
  readonly replyWith: (reply: StubListenReply) => void;
}

// A listener that answers every question with the same words until a test gives it another reply.
export function buildStubAudioListener(): StubAudioListener {
  const requests: AudioListenRequest[] = [];
  let reply: StubListenReply | null = null;

  return {
    requests,
    replyWith: (next) => {
      reply = next;
    },
    listen: (request) => {
      requests.push(request);

      if (reply !== null) {
        return Promise.resolve(reply(request));
      }

      return Promise.resolve({
        kind: 'answered',
        text: 'The chorus lifts a third. [01:32]',
        costUSD: 0.004,
      });
    },
  };
}

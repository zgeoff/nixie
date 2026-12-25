import { encodeTestPicture } from '@heynixie/files/test-utils';
import type { DrawReply, DrawRequest, ImageProvider } from '../types.ts';

type Reply = (request: DrawRequest, signal: AbortSignal) => DrawReply | Promise<DrawReply>;

export interface ScriptedProvider {
  readonly provider: ImageProvider;

  // What each request asked for, in order.
  readonly requests: DrawRequest[];
  readonly takes: { source: boolean; references: boolean };

  // Every later request gets this reply. Until then each gets a picture of 100 by 50 pixels.
  readonly replyWith: (reply: Reply) => void;
}

// A provider that makes a real request through the attempt's network, then answers as the test says.
export function createScriptedProvider(id: string, name: string): ScriptedProvider {
  const requests: DrawRequest[] = [];
  const takes = { source: true, references: true };
  const host = `${id}.example`;

  const state: { reply: Reply } = {
    reply: async () => ({
      kind: 'image',
      bytes: await encodeTestPicture({ width: 100, height: 50 }, 'png'),
    }),
  };

  return {
    requests,
    takes,
    replyWith: (reply) => {
      state.reply = reply;
    },
    provider: {
      id,
      name,
      host,
      takes,
      keySites: {
        origins: [`https://${host}`],
        methods: ['POST'],
        placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
      },
      draw: async (request, context) => {
        await context.network.fetch(`https://${host}/draw`, {
          method: 'POST',
          body: request.prompt,
          secret: context.secret,
          signal: context.signal,
        });

        requests.push(request);

        return state.reply(request, context.signal);
      },
    },
  };
}

import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import { z } from 'zod';
import type { ScriptedBody, ScriptedReply } from './types.ts';

export interface ScriptedModel {
  readonly url: string;
  readonly requests: readonly ScriptedBody[];
  readonly addReplies: (...replies: readonly ScriptedReply[]) => void;
  readonly stop: () => Promise<void>;
}

const messageSchema = z.looseObject({ role: z.string(), content: z.unknown() });
const toolSchema = z.looseObject({ name: z.string() });

const scriptedBodySchema = z.looseObject({
  system: z.unknown().exactOptional(),
  messages: z.array(messageSchema).exactOptional(),
  tools: z.array(toolSchema).exactOptional(),
});

// A stand-in for the model's API on a local port. One queue answers every request, and a request
// that meets no reply is refused, so an unplanned turn fails loudly.
export function startScriptedModel(onRefused: (reason: string) => void): ScriptedModel {
  const requests: ScriptedBody[] = [];
  const script: ScriptedReply[] = [];

  const answerRequest = async (request: Request): Promise<Response> => {
    const text = await request.text();

    const body = scriptedBodySchema.parse(JSON.parse(text));

    requests.push(body);

    // A reply with a `when` answers only a request whose body it accepts, so two threads that ask at
    // the same time each get their own reply.
    const index = script.findIndex((entry) => entry.when === undefined || entry.when(body));
    const reply = index === -1 ? undefined : script.splice(index, 1)[0];
    const answer = buildAnswer(reply, body);

    if (typeof answer === 'string') {
      onRefused(answer);
    }

    // nixie never sends a request again after a 400
    const scripted =
      typeof answer === 'string'
        ? ({
            kind: 'error',
            status: 400,
            body: { type: 'error', error: { type: 'invalid_request_error', message: answer } },
          } as const)
        : answer;

    return buildScriptedFetch([scripted]).send(request.url, {
      method: 'POST',
      body: text,
    });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    requests,
    addReplies: (...replies) => {
      script.push(...replies);
    },
    stop: () => server.stop(true),
  };
}

// The answer a reply gives the request, or why there is none.
function buildAnswer(
  reply: ScriptedReply | undefined,
  body: ScriptedBody,
): ScriptedAnswer | string {
  if (reply === undefined) {
    return 'the scripted model has no reply left';
  }

  if ('text' in reply) {
    return buildMessagesStream({
      blocks: [{ type: 'text', text: reply.text }],
      stopReason: 'end_turn',
    });
  }

  const name = reply.toolUse.name;
  const input = reply.toolUse.input;

  try {
    return buildMessagesStream({
      blocks: [
        {
          type: 'tool_use',
          id: `toolu_${crypto.randomUUID().replaceAll('-', '')}`,
          name,
          input: typeof input === 'function' ? input(body) : input,
        },
      ],
      stopReason: 'tool_use',
    });
  } catch (error) {
    // the reply needs an ID that the request's results lack
    return `the scripted model could not call ${name}: ${String(error)}`;
  }
}

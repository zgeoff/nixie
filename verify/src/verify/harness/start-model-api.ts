import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { holdAnswer } from './hold-answer.ts';
import { isWorkingLineRequest } from './is-working-line-request.ts';
import type { ModelKind, ScriptedBody, ScriptedReply } from './types.ts';

export interface ModelAPI {
  // the address nixie sends its model requests to
  readonly url: string;

  // each request nixie sent since the last reset, whichever model answered it
  readonly requests: readonly ScriptedBody[];

  readonly addReplies: (...replies: readonly ScriptedReply[]) => void;

  // While the model is down, each request is refused as overloaded, and takes no reply.
  readonly setDown: (isDown: boolean) => void;

  // Answers from the model from now on, and forgets every request and every reply that waits.
  readonly reset: (model: ModelKind) => void;

  readonly stop: () => Promise<void>;
}

interface ModelAPIOptions {
  readonly model: ModelKind;

  // 0 takes a free port
  readonly port: number;

  // where the real model answers, or null when there is none
  readonly realURL: string | null;

  readonly onRefused: (reason: string) => void;
}

// The model's API on a local port. It keeps each request, then passes it on to the real model or
// answers it from one queue of replies. A request that meets no reply is refused, so an unplanned
// turn fails loudly.
export function startModelAPI(options: ModelAPIOptions): ModelAPI {
  const requests: ScriptedBody[] = [];
  const script: ScriptedReply[] = [];
  const answering = { model: options.model, isDown: false };

  const answerScripted = async (request: Request, text: string, body: ScriptedBody) => {
    // A reply with a `when` answers only a request whose body it accepts, so two threads that ask at
    // the same time each get their own reply.
    const index = script.findIndex((entry) =>
      entry.when === undefined ? !isWorkingLineRequest(body) : entry.when(body),
    );

    const reply = index === -1 ? undefined : script.splice(index, 1)[0];
    const answer = buildAnswer(reply, body);

    if (typeof answer === 'string') {
      options.onRefused(answer);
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

    const sent = await buildScriptedFetch([scripted]).send(request.url, {
      method: 'POST',
      body: text,
    });

    return reply !== undefined && 'text' in reply && reply.holdMs !== undefined
      ? holdAnswer(sent, reply.holdMs)
      : sent;
  };

  const answerRequest = async (request: Request): Promise<Response> => {
    const text = await request.text();

    const body = parseBody(text);

    requests.push(body);

    if (answering.isDown) {
      return Response.json(
        { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
        { status: 529 },
      );
    }

    return answering.model === 'real' && options.realURL !== null
      ? sendToReal(request, text, options.realURL)
      : answerScripted(request, text, body);
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port,

    // a model can think for minutes between two parts of its answer
    idleTimeout: 0,
    fetch: answerRequest,
  });

  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    requests,
    addReplies: (...replies) => {
      script.push(...replies);
    },
    setDown: (isDown) => {
      answering.isDown = isDown;
    },
    reset: (model) => {
      answering.model = model;
      answering.isDown = false;
      requests.length = 0;
      script.length = 0;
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
        ...(reply.sayFirst === undefined ? [] : [{ type: 'text' as const, text: reply.sayFirst }]),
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

const messageSchema = z.looseObject({ role: z.string(), content: z.unknown() });
const toolSchema = z.looseObject({ name: z.string() });

const scriptedBodySchema = z.looseObject({
  system: z.unknown().exactOptional(),
  messages: z.array(messageSchema).exactOptional(),
  tools: z.array(toolSchema).exactOptional(),
});

function parseBody(text: string): ScriptedBody {
  try {
    return scriptedBodySchema.parse(JSON.parse(text));
  } catch {
    // the model's API says what is wrong with it
    return {};
  }
}

async function sendToReal(request: Request, text: string, realURL: string): Promise<Response> {
  const asked = new URL(request.url);
  const real = new URL(realURL);

  real.pathname = asked.pathname;
  real.search = asked.search;

  const sent = await toSettledResult(
    fetch(real, {
      method: request.method,
      headers: collectPassedHeaders(request.headers),
      signal: request.signal,
      redirect: 'manual',

      // the bytes go on as they came, with the header that says how to read them
      decompress: false,
      ...(text === '' ? {} : { body: text }),
    }),
  );

  if (sent.status === 'rejected') {
    return Response.json(
      { type: 'error', error: { type: 'api_error', message: 'could not reach the model API' } },
      { status: 502 },
    );
  }

  const answer = sent.value;

  return new Response(answer.body, {
    status: answer.status,
    headers: collectPassedHeaders(answer.headers),
  });
}

// What belongs to one connection, and never to the next. The key that nixie sends is made up, so the
// real model gets its credential from whatever stands between the two.
const ownHeaders = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'authorization',
  'x-api-key',
]);

function collectPassedHeaders(headers: Headers): [string, string][] {
  return [...headers].filter(([name]) => !ownHeaders.has(name));
}

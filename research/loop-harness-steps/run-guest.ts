import { appendFileSync } from 'node:fs';
import { connect } from 'node:net';
import { type AssistantMessage, type Context, isContextOverflow, type Message } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';
import type {
  AnswerBlock,
  FrameInput,
  JSONObject,
  LoopGuestFrame,
  LoopHostFrame,
  LoopTurnProfile,
  ModelAnswer,
  Stop,
} from './types.ts';

// The guest: it takes one model input in a `request` frame, sends one request through the provider
// package with no retry, and answers with one `answer` or `failed` frame. It runs no loop and no
// tool, reads no file, and holds nothing between 2 requests but the open connection.
export interface GuestOptions {
  readonly socketPath: string;
  // where the guest writes each request it sends, with its secret headers redacted, for the checks
  readonly payloadFile?: string;
  // The guest kills itself after a stream that ended with a whole answer, and before it sends the
  // answer frame. It writes the kill to this file first, so the row counts a kill only when one
  // happened in that state.
  readonly killAfterStreamFile?: string;
}

const options = JSON.parse(process.env.GUEST_OPTIONS ?? '{}') as GuestOptions;
const brokerPlaceholder = 'broker-placeholder';
const secretHeaders = ['authorization', 'x-api-key', 'cookie', 'proxy-authorization'];
const socket = connect(options.socketPath);
const aborts = new Map<number, AbortController>();

socket.on(
  'data',
  makeFrameReader((value) => {
    const frame = value as LoopHostFrame;

    if (frame.type === 'abort') {
      aborts.get(frame.request)?.abort();

      return;
    }

    const abort = new AbortController();
    aborts.set(frame.request, abort);
    void requestAnthropic(frame.input, frame.profile, abort.signal)
      .catch((error: unknown): ModelAnswer => ({ type: 'failed', error: 'guest', detail: String(error) }))
      .then((answer) => {
        if (options.killAfterStreamFile !== undefined && answer.type === 'answer') {
          appendFileSync(options.killAfterStreamFile, `${JSON.stringify({ type: 'kill', point: 'K4', target: 'G' })}\n`);
          process.kill(process.pid, 'SIGKILL');
        }

        const reply: LoopGuestFrame = { request: frame.request, ...answer };
        writeFrame(socket, reply);
      });
  }),
);
socket.on('close', () => process.exit(0));

// The one adapter of the spike, for `api: anthropic-messages` with an API key or a plan login. It
// maps the frame's input to the package's messages and the package's answer back, and adds no text
// and no ID of its own.
async function requestAnthropic(input: FrameInput, profile: LoopTurnProfile, signal: AbortSignal): Promise<ModelAnswer> {
  const models = createModels();
  const provider = anthropicProvider();
  models.setProvider(provider);
  const listed = models.getModels(provider.id).find((model) => model.id === profile.model);

  if (listed === undefined) {
    return { type: 'failed', error: 'guest', detail: `the provider lists no model ${profile.model}` };
  }

  const model = { ...listed, baseUrl: profile.baseURL };
  // The package reads this prefix as the mark of a plan token and then sends the plan's request shape.
  const standIn = profile.credential.kind === 'claude_plan' ? `sk-ant-oat-${brokerPlaceholder}` : brokerPlaceholder;
  let callIDs: string[] = [];
  let callNames: string[] = [];
  const messages: Message[] = input.messages.map((message): Message => {
    if (message.role === 'assistant') {
      const calls = message.content.filter((block) => block.type === 'call');
      callIDs = calls.map((call) => call.id);
      callNames = calls.map((call) => call.name);

      return {
        role: 'assistant',
        api: model.api,
        provider: model.provider,
        model: model.id,
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: emptyCost },
        stopReason: calls.length > 0 ? 'toolUse' : 'stop',
        timestamp: 0,
        content: message.content.map((block) => {
          if (block.type === 'text') {
            return { type: 'text', text: block.text, ...(block.signature === undefined ? {} : { textSignature: block.signature }) };
          }

          if (block.type === 'reasoning') {
            return {
              type: 'thinking',
              thinking: block.text,
              ...(block.signature === undefined ? {} : { thinkingSignature: block.signature }),
              ...(block.isRedacted === true ? { redacted: true } : {}),
            };
          }

          return { type: 'toolCall', id: block.id, name: block.name, arguments: block.input as never };
        }),
      } as AssistantMessage;
    }

    const content = message.content.map((block) =>
      block.type === 'text'
        ? { type: 'text' as const, text: block.text }
        : { type: 'image' as const, data: block.data, mimeType: block.mediaType },
    );

    if (message.role === 'user') {
      return { role: 'user', content, timestamp: 0 };
    }

    return {
      role: 'toolResult',
      toolCallId: callIDs[message.call] ?? '',
      toolName: callNames[message.call] ?? '',
      content,
      isError: message.isError,
      timestamp: 0,
    } as Message;
  });
  const context: Context = {
    systemPrompt: input.system,
    messages,
    tools: input.tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.inputSchema })),
  };
  const stream = models.streamSimple(model, context, {
    apiKey: standIn,
    maxRetries: 0,
    cacheRetention: profile.cacheLifetime,
    sessionId: input.cacheKey,
    signal,
    reasoning: profile.effort === 'max' || profile.effort === 'xhigh' ? 'high' : profile.effort,
    fetch: sendAndRecord as typeof fetch,
  });

  for await (const _event of stream) {
    // the guest streams nothing to the host: the answer goes back whole
  }

  const answer = await stream.result();
  const usage = {
    input: answer.usage.input,
    output: answer.usage.output,
    cacheRead: answer.usage.cacheRead,
    cacheWrite: answer.usage.cacheWrite,
  };

  if (answer.stopReason === 'aborted') {
    return { type: 'failed', error: 'aborted', detail: answer.errorMessage ?? '', usage };
  }

  if (answer.stopReason === 'error') {
    const error = isContextOverflow(answer) ? 'overflow' : pickErrorKind(answer.errorMessage ?? '');

    return { type: 'failed', error, detail: answer.errorMessage ?? '', usage };
  }

  const stop: Stop =
    answer.rawStopReason === 'refusal'
      ? 'refusal'
      : answer.stopReason === 'length'
        ? 'output_cap'
        : answer.stopReason === 'toolUse'
          ? 'calls'
          : 'end';
  const content = answer.content.flatMap((block): AnswerBlock[] => {
    if (block.type === 'text') {
      return [{ type: 'text', text: block.text, ...(block.textSignature === undefined ? {} : { signature: block.textSignature }) }];
    }

    if (block.type === 'thinking') {
      return [
        {
          type: 'reasoning',
          text: block.thinking,
          ...(block.thinkingSignature === undefined ? {} : { signature: block.thinkingSignature }),
          ...(block.redacted === true ? { isRedacted: true as const } : {}),
        },
      ];
    }

    // a call that the output cap or a refusal cut holds part of its input
    return stop === 'calls' ? [{ type: 'call', id: block.id, name: block.name, input: block.arguments as JSONObject }] : [];
  });

  return { type: 'answer', message: { role: 'assistant', content }, stop, usage };
}

const emptyCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

function pickErrorKind(detail: string): string {
  if (/overloaded|529/i.test(detail)) {
    return 'overloaded';
  }

  if (/401|403|authentication|permission/i.test(detail)) {
    return 'auth';
  }

  return /429|rate/i.test(detail) ? 'rate_limit' : 'api_error';
}

// Keeps the origin and the API's own last 2 path segments. A stand-in broker's path is a secret of
// its row, and a saved capture must not hold it.
function redactPath(url: string): string {
  const parsed = new URL(url);
  const segments = parsed.pathname.split('/').filter((segment) => segment !== '');

  return segments.length <= 2 ? `${parsed.origin}${parsed.pathname}` : `${parsed.origin}/[redacted]/${segments.slice(-2).join('/')}`;
}

async function sendAndRecord(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (options.payloadFile !== undefined && typeof init?.body === 'string') {
    const headers = Object.fromEntries(
      [...new Headers(init.headers)].map(([name, value]) => [name, secretHeaders.includes(name) ? '[redacted]' : value]),
    );
    appendFileSync(
      options.payloadFile,
      `${JSON.stringify({
        url: redactPath(String(input instanceof Request ? input.url : input)),
        headers,
        bodySha256: new Bun.CryptoHasher('sha256').update(init.body).digest('hex'),
        body: JSON.parse(init.body) as unknown,
      })}\n`,
    );
  }

  return fetch(input, init);
}

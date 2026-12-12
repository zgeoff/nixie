import type { ModelAPIEndpointName } from '@heynixie/wire/gateway';
import { findModelAPIEndpoint, modelAPIs } from '@heynixie/wire/gateway';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { pickSearchCall } from './pick-search-call';

export interface ScriptedUsage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_creation_input_tokens?: number;
  readonly cache_read_input_tokens?: number;
  readonly cache_creation?: {
    readonly ephemeral_5m_input_tokens: number;
    readonly ephemeral_1h_input_tokens: number;
  };
}

interface ScriptedResponsesUsage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly input_tokens_details?: {
    readonly cached_tokens: number;
    readonly cache_write_tokens?: number;
    readonly cache_write_tokens_details?: {
      readonly ttl_30m_tokens: number;
      readonly ttl_12h_tokens: number;
    };
  };
  readonly output_tokens_details?: { readonly reasoning_tokens: number };
}

const scriptedMessageSchema = z.looseObject({ role: z.string(), content: z.unknown() });
const scriptedToolSchema = z.looseObject({ name: z.string() });

const scriptedModelBodySchema = z.looseObject({
  model: z.string().exactOptional(),
  stream: z.boolean().exactOptional(),
  system: z.unknown().exactOptional(),
  messages: scriptedMessageSchema.array().exactOptional(),
  tools: scriptedToolSchema.array().exactOptional(),
  input: z.unknown().exactOptional(),
});

type ScriptedModelBody = z.infer<typeof scriptedModelBodySchema>;

interface ScriptedMatch {
  readonly when?: (body: ScriptedModelBody) => boolean;
}

interface ScriptedToolUse {
  readonly name: string;

  // the namespace that the Responses API groups a tool under, such as an MCP server's
  readonly namespace?: string;

  // a function builds the input from the request the reply answers, when a value in the
  // input, such as an ID, is known only from an earlier tool result in that request
  readonly input:
    | Readonly<Record<string, unknown>>
    | ((body: ScriptedModelBody) => Readonly<Record<string, unknown>>);
}

// A message holds text, a tool call, or both: the text comes first, as the model writes it
// before it calls a tool.
type ScriptedMessage = (
  | { readonly text: string; readonly toolUse?: ScriptedToolUse }
  | { readonly toolUse: ScriptedToolUse; readonly text?: string }
) &
  ScriptedMatch & {
    readonly gate?: Promise<void>;

    readonly inputTokens?: number;

    readonly usage?: ScriptedUsage;
    readonly responsesUsage?: ScriptedResponsesUsage;
  };

interface ScriptedRefusal extends ScriptedMatch {
  readonly refusal: string;
  readonly gate?: Promise<void>;
}

interface ScriptedAuthFailure extends ScriptedMatch {
  readonly authFailure: string;
  readonly gate?: Promise<void>;
}

// an error answer with the status of the caller's choice, such as a 400 that a client does not
// retry or a 500 that it does
interface ScriptedFailure extends ScriptedMatch {
  readonly failure: { readonly status: number; readonly message: string };
  readonly gate?: Promise<void>;
}

export type ScriptedReply =
  | ScriptedMessage
  | ScriptedRefusal
  | ScriptedAuthFailure
  | ScriptedFailure;

export interface ScriptedModelRequest {
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: ScriptedModelBody | null;
}

export interface ScriptedModel {
  readonly url: string;
  readonly requests: readonly ScriptedModelRequest[];

  readonly addReplies: (...replies: readonly ScriptedReply[]) => void;
  readonly stop: () => Promise<void>;
}

export interface ScriptedModelOptions {
  // answers a request that offers a reply's tool deferred, and has not loaded it, with a search
  // that loads the tool, and keeps the reply for the next request, as a model on a harness with
  // tool search does
  readonly isSearchFirst?: boolean;
}

export function startScriptedModel(options: ScriptedModelOptions = {}): ScriptedModel {
  const requests: ScriptedModelRequest[] = [];
  const script: ScriptedReply[] = [];

  const answerRequest = async (request: Request) => {
    const recorded = await readRequest(request);

    requests.push(recorded);

    const response = renderResponse(request.method, recorded, script, options);

    await response.gate;

    return response.response;
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerRequest,
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    requests,
    addReplies: (...replies) => {
      script.push(...replies);
    },
    stop: async () => {
      await server.stop(true);
    },
  };
}

async function readRequest(request: Request): Promise<ScriptedModelRequest> {
  const text = request.method === 'POST' ? await request.text() : '';

  return {
    path: new URL(request.url).pathname,
    headers: Object.fromEntries(request.headers),
    body: text === '' ? null : scriptedModelBodySchema.parse(JSON.parse(text)),
  };
}

interface RenderedResponse {
  readonly response: Response;
  readonly gate?: Promise<void>;
}

function renderResponse(
  method: string,
  request: ScriptedModelRequest,
  script: ScriptedReply[],
  options: ScriptedModelOptions,
): RenderedResponse {
  const endpoint = findScriptedEndpoint(method, request.path);

  return match(endpoint)
    .with('count_tokens', () => ({ response: Response.json({ input_tokens: 10 }) }))
    .with('messages', 'responses', (name) =>
      renderScriptedReply(name, request.body, script, options),
    )
    .with('models', null, () => ({ response: renderNotFound() }))
    .exhaustive();
}

function findScriptedEndpoint(method: string, path: string): ModelAPIEndpointName | null {
  return (
    modelAPIs.map((api) => findModelAPIEndpoint(api, method, path)).find((name) => name !== null) ??
    null
  );
}

function renderScriptedReply(
  endpoint: 'messages' | 'responses',
  body: ScriptedModelBody | null,
  script: ScriptedReply[],
  options: ScriptedModelOptions,
): RenderedResponse {
  if (body === null) {
    return { response: renderNotFound() };
  }

  // A reply with a `when` answers only a request whose body it accepts, so two callers that ask
  // at the same time each get their own reply.
  const index = script.findIndex((entry) => entry.when === undefined || entry.when(body));
  const queued = index === -1 ? undefined : script[index];

  if (queued === undefined) {
    return { response: renderRefusal('the scripted model has no reply left') };
  }

  const searchCall =
    options.isSearchFirst === true && 'toolUse' in queued && queued.toolUse !== undefined
      ? pickSearchCall(queued.toolUse.name, body)
      : null;

  const scripted: ScriptedReply =
    searchCall === null ? (script.splice(index, 1)[0] ?? queued) : { toolUse: searchCall };

  const reply = resolveToolInput(scripted, body);
  const model = body.model ?? 'stub';
  const isStream = body.stream === true;

  const response = match(endpoint)
    .with('responses', () => buildResponsesReply(reply, model, isStream))
    .with('messages', () => buildReplyResponse(reply, model, isStream))
    .exhaustive();

  return reply.gate === undefined ? { response } : { response, gate: reply.gate };
}

function renderNotFound(): Response {
  return new Response('not found', { status: 404 });
}

function renderRefusal(message: string): Response {
  return Response.json(
    { type: 'error', error: { type: 'invalid_request_error', message } },
    { status: 400 },
  );
}

function resolveToolInput(reply: ScriptedReply, body: ScriptedModelBody): ScriptedReply {
  if (
    !('toolUse' in reply) ||
    reply.toolUse === undefined ||
    typeof reply.toolUse.input !== 'function'
  ) {
    return reply;
  }

  return { ...reply, toolUse: { ...reply.toolUse, input: reply.toolUse.input(body) } };
}

function buildResponsesReply(reply: ScriptedReply, model: string, isStream: boolean): Response {
  if ('failure' in reply) {
    return Response.json(
      { error: { type: 'invalid_request_error', code: null, message: reply.failure.message } },
      { status: reply.failure.status },
    );
  }

  if (!('text' in reply) && !('toolUse' in reply)) {
    return renderRefusal(
      'the scripted model answers the Responses endpoint only with text or a tool call',
    );
  }

  // a client that follows each output item, such as the Codex CLI, reads its ID and its start and
  // end events, as the real API sends them
  const item =
    reply.toolUse === undefined
      ? {
          type: 'message',
          id: `msg_${crypto.randomUUID().replaceAll('-', '')}`,
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: reply.text, annotations: [] }],
        }
      : {
          type: 'function_call',
          id: `fc_${crypto.randomUUID().replaceAll('-', '')}`,
          call_id: `call_${crypto.randomUUID().replaceAll('-', '')}`,
          name: reply.toolUse.name,
          ...(reply.toolUse.namespace === undefined ? {} : { namespace: reply.toolUse.namespace }),
          arguments: JSON.stringify(reply.toolUse.input),
          status: 'completed',
        };

  const completed = {
    id: `resp_${crypto.randomUUID().replaceAll('-', '')}`,
    object: 'response',
    model,
    status: 'completed',
    output: [item],
    usage: buildResponsesUsage(reply.responsesUsage),
  };

  if (!isStream) {
    return Response.json(completed);
  }

  const events = [
    {
      type: 'response.created',
      response: { ...completed, status: 'in_progress', output: [], usage: null },
    },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...item, status: 'in_progress', content: [] },
    },
    ...(reply.toolUse === undefined && reply.text !== undefined
      ? [{ type: 'response.output_text.delta', delta: reply.text }]
      : []),
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: completed },
  ];

  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

// a client such as the Codex CLI reads the total, and the detail objects, from the usage as the real
// API sends it
function buildResponsesUsage(usage: ScriptedResponsesUsage | undefined) {
  const given = usage ?? { input_tokens: 10, output_tokens: 5 };

  return {
    ...given,
    total_tokens: given.input_tokens + given.output_tokens,
    input_tokens_details: given.input_tokens_details ?? { cached_tokens: 0 },
    output_tokens_details: given.output_tokens_details ?? { reasoning_tokens: 0 },
  };
}

function buildReplyResponse(reply: ScriptedReply, model: string, isStream: boolean): Response {
  if ('refusal' in reply) {
    return renderRefusal(reply.refusal);
  }

  if ('authFailure' in reply) {
    return renderAuthFailure(reply.authFailure);
  }

  if ('failure' in reply) {
    return Response.json(
      { type: 'error', error: { type: 'api_error', message: reply.failure.message } },
      { status: reply.failure.status },
    );
  }

  return isStream ? renderStream(reply, model) : renderWhole(reply, model);
}

function renderAuthFailure(message: string): Response {
  return Response.json(
    { type: 'error', error: { type: 'authentication_error', message } },
    { status: 401, headers: { 'x-should-retry': 'false' } },
  );
}

function renderStream(reply: ScriptedMessage, model: string): Response {
  const blocks = buildBlocks(reply);
  const usage = buildUsage(reply);
  const hasTool = reply.toolUse !== undefined;

  const events = [
    {
      type: 'message_start',
      message: {
        id: `msg_${crypto.randomUUID()}`,
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { ...usage, output_tokens: 1 },
      },
    },
    ...blocks.flatMap((block, index) => [
      {
        type: 'content_block_start',
        index,
        content_block:
          block.type === 'tool_use' ? { ...block, input: {} } : { type: 'text', text: '' },
      },
      {
        type: 'content_block_delta',
        index,
        delta:
          block.type === 'tool_use'
            ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }
            : { type: 'text_delta', text: block.text },
      },
      { type: 'content_block_stop', index },
    ]),
    {
      type: 'message_delta',
      delta: { stop_reason: hasTool ? 'tool_use' : 'end_turn', stop_sequence: null },
      usage: { output_tokens: usage.output_tokens },
    },
    { type: 'message_stop' },
  ];

  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

type ScriptedBlock =
  | { readonly type: 'text'; readonly text: string }
  | {
      readonly type: 'tool_use';
      readonly id: string;
      readonly name: string;
      readonly input: unknown;
    };

function buildBlocks(reply: ScriptedMessage): readonly ScriptedBlock[] {
  return [
    ...(reply.text === undefined ? [] : [{ type: 'text' as const, text: reply.text }]),
    ...(reply.toolUse === undefined
      ? []
      : [
          {
            type: 'tool_use' as const,
            id: `toolu_${crypto.randomUUID().replaceAll('-', '')}`,
            name: reply.toolUse.name,
            input: reply.toolUse.input,
          },
        ]),
  ];
}

function buildUsage(reply: ScriptedMessage): ScriptedUsage {
  return reply.usage ?? { input_tokens: reply.inputTokens ?? 10, output_tokens: 5 };
}

function renderWhole(reply: ScriptedMessage, model: string): Response {
  return Response.json({
    id: `msg_${crypto.randomUUID()}`,
    type: 'message',
    role: 'assistant',
    model,
    content: buildBlocks(reply),
    stop_reason: reply.toolUse === undefined ? 'end_turn' : 'tool_use',
    stop_sequence: null,
    usage: buildUsage(reply),
  });
}

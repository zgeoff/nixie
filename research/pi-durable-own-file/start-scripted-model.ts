// A local server that speaks the Anthropic Messages wire format and streams the scenario's 3
// answers: 3 parallel lookups, then one note, then text. It keeps each request it received, and it
// can stall the first answer's stream or answer a request with an overload.

export type Stall = 'none' | 'before-partial' | 'after-partial';

export interface ScriptedRequest {
  readonly at: number;
  readonly call: 'lookups' | 'note' | 'answer';
  readonly kind: 'full' | 'continuation';
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
  // the ID of the answer this request gets, which a later continuation names as the one it follows
  readonly messageID: string;
  // tokens the provider would bill for this request: the input, and the output it had streamed
  // when the stream ended or was cut
  paidInput: number;
  paidOutput: number;
  finished: boolean;
}

export interface ScriptedModel {
  url: string;
  readonly requests: ScriptedRequest[];
  // where the first answer's stream stalls, and how many more times: 'before-partial' stalls once
  // the third text delta is sent, 'after-partial' once the seventh is
  stall: Stall;
  stallsLeft: number;
  // how many more requests get an overload answer in place of a stream
  overloadsLeft: number;
  // milliseconds between 2 stream events
  eventDelayMs: number;
  // resolves the next time a stream reaches its stall, or an overload answer is sent
  readonly waitForEvent: () => Promise<string>;
  readonly stop: () => Promise<void>;
}

const INPUT_TOKENS = 100;
const SECRET_HEADERS = new Set(['authorization', 'x-api-key', 'cookie']);

export function startScriptedModel(): ScriptedModel {
  const requests: ScriptedRequest[] = [];
  let waiters: ((event: string) => void)[] = [];

  function publishEvent(event: string): void {
    const current = waiters;
    waiters = [];

    for (const waiter of current) {
      waiter(event);
    }
  }

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answerRequest,
  });

  const model: ScriptedModel = {
    url: server.url.origin,
    requests,
    stall: 'none',
    stallsLeft: 0,
    overloadsLeft: 0,
    eventDelayMs: 40,
    waitForEvent: () =>
      new Promise((resolve) => {
        waiters.push(resolve);
      }),
    stop: () => server.stop(true),
  };

  async function answerRequest(request: Request): Promise<Response> {
    const body = (await request.json()) as Record<string, unknown>;
    const record: ScriptedRequest = {
      at: Date.now(),
      call: pickCall(body),
      kind: body['system'] === undefined && body['tools'] === undefined ? 'continuation' : 'full',
      headers: redactHeaders(request.headers),
      body,
      messageID: `msg_scripted_${requests.length + 1}`,
      paidInput: 0,
      paidOutput: 0,
      finished: false,
    };
    requests.push(record);

    if (model.overloadsLeft > 0) {
      model.overloadsLeft -= 1;
      record.finished = true;
      publishEvent('overload');

      return Response.json(
        { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
        { status: 529 },
      );
    }

    record.paidInput = INPUT_TOKENS;
    const events = buildEvents(record.call, requests.length, String(body['model']));
    let stall: Stall = 'none';

    if (record.call === 'lookups' && model.stallsLeft > 0) {
      model.stallsLeft -= 1;
      stall = model.stall;
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const [index, event] of events.entries()) {
          controller.enqueue(encoder.encode(`event: ${event['type']}\ndata: ${JSON.stringify(event)}\n\n`));

          if (event['type'] === 'content_block_delta') {
            record.paidOutput += 1;
          }

          if ((stall === 'before-partial' && index === 4) || (stall === 'after-partial' && index === 8)) {
            publishEvent(`stalled ${stall}`);
            await new Promise(() => undefined);
          }

          await Bun.sleep(model.eventDelayMs);
        }

        record.finished = true;
        controller.close();
      },
    });

    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream', 'request-id': `req_${requests.length}` },
    });
  }

  return model;
}

function redactHeaders(headers: Headers): Record<string, string> {
  return Object.fromEntries(
    [...headers].map(([name, value]) => [name, SECRET_HEADERS.has(name.toLowerCase()) ? '[redacted]' : value]),
  );
}

// Picks the answer from the tool results in the last message, so a continuation request, which
// holds only the new messages, gets the same answer as a full one.
function pickCall(body: Record<string, unknown>): ScriptedRequest['call'] {
  const messages = (body['messages'] ?? []) as { role: string; content: unknown }[];
  const last = JSON.stringify(messages.at(-1) ?? {});

  if (last.includes('toolu_note')) {
    return 'answer';
  }

  return last.includes('toolu_a') || last.includes('toolu_b') || last.includes('toolu_c') ? 'note' : 'lookups';
}

type WireEvent = Record<string, unknown>;

function buildEvents(call: ScriptedRequest['call'], requestNumber: number, modelID: string): WireEvent[] {
  const start: WireEvent = {
    type: 'message_start',
    message: {
      id: `msg_scripted_${requestNumber}`,
      type: 'message',
      role: 'assistant',
      model: modelID,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: INPUT_TOKENS,
        output_tokens: 1,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    },
  };
  const blocks: WireEvent[][] = [];

  if (call === 'lookups') {
    blocks.push(buildText(0, 'I will look up all three values now, the first, the second and the third, at once.'));
    blocks.push(buildToolUse(1, 'toolu_a', 'lookup_a', { key: 'alpha' }));
    blocks.push(buildToolUse(2, 'toolu_b', 'lookup_b', { key: 'beta' }));
    blocks.push(buildToolUse(3, 'toolu_c', 'lookup_c', { key: 'gamma' }));
  } else if (call === 'note') {
    blocks.push(buildToolUse(0, 'toolu_note', 'write_note', { text: 'alpha beta gamma' }));
  } else {
    blocks.push(buildText(0, 'The three values are noted. That is the whole answer to the question.'));
  }

  const deltas = blocks.flat();
  const outputTokens = deltas.filter((event) => event['type'] === 'content_block_delta').length;

  return [
    start,
    ...deltas,
    {
      type: 'message_delta',
      delta: { stop_reason: call === 'answer' ? 'end_turn' : 'tool_use', stop_sequence: null },
      usage: { output_tokens: outputTokens },
    },
    { type: 'message_stop' },
  ];
}

function buildText(index: number, text: string): WireEvent[] {
  const words = text.split(' ');

  return [
    { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
    ...words.map((word, position) => ({
      type: 'content_block_delta',
      index,
      delta: { type: 'text_delta', text: position === 0 ? word : ` ${word}` },
    })),
    { type: 'content_block_stop', index },
  ];
}

function buildToolUse(index: number, id: string, name: string, input: Record<string, string>): WireEvent[] {
  const json = JSON.stringify(input);
  const half = Math.ceil(json.length / 2);

  return [
    { type: 'content_block_start', index, content_block: { type: 'tool_use', id, name, input: {} } },
    { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: json.slice(0, half) } },
    { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: json.slice(half) } },
    { type: 'content_block_stop', index },
  ];
}

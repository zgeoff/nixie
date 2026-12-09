// A local server that speaks the Anthropic Messages wire format and plays the scenario: 3 lookups
// together, then a note, then a text answer. A call whose result says its outcome is unknown is
// called once more, as a careful model would. The server also holds the tools' side effects, so a
// count of tool runs survives a kill of the host. It lives in the process that drives the rows.
export interface CapturedRequest {
  readonly ordinal: number;
  readonly atMs: number;
  readonly stage: string;
  readonly headers: Record<string, string>;
  readonly body: { system?: unknown; tools?: unknown; messages?: unknown[] } & Record<string, unknown>;
  // the SHA-256 of the body's bytes as they arrived, before any parse
  readonly bodySha256: string;
  readonly inputTokens: number;
  outputTokens: number;
  isComplete: boolean;
}

export interface ScriptPlan {
  // request ordinals, from 1, that stream 3 pieces of text and then stall until the connection closes
  stallOrdinals?: number[];
  // request ordinals that fail, with the status and the error type to answer
  failures?: { ordinal: number; status: number; type: string; message: string }[];
  // tools whose side effect starts and then waits, until `/release` is called or the caller goes away
  holdTools?: string[];
  // the model calls lookup_b once more after the lookups have answered, with equal input
  repeatsLookupB?: boolean;
}

export interface ScriptedModel {
  readonly url: string;
  readonly requests: CapturedRequest[];
  readonly toolRuns: Record<string, number>;
  // side effects that have started and not yet returned
  toolsRunning: number;
  isReleased: boolean;
  plan: ScriptPlan;
  // called when a request has streamed its 3 pieces and stalled
  onStall: ((ordinal: number) => void) | null;
  reset(plan: ScriptPlan): void;
  stop(): Promise<void>;
}

const secretHeaders = ['authorization', 'x-api-key', 'cookie', 'proxy-authorization'];

export function startScriptedModel(): ScriptedModel {
  const model: ScriptedModel = {
    url: '',
    requests: [],
    toolRuns: {},
    toolsRunning: 0,
    isReleased: false,
    plan: {},
    onStall: null,
    reset(plan) {
      model.requests.length = 0;

      for (const name of Object.keys(model.toolRuns)) {
        delete model.toolRuns[name];
      }

      model.toolsRunning = 0;
      model.isReleased = false;
      model.onStall = null;
      model.plan = plan;
    },
    stop: () => server.stop(true),
  };

  async function answerRequest(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;

    if (path === '/tool-state') {
      return Response.json({ running: model.toolsRunning });
    }

    if (path === '/release') {
      model.isReleased = true;

      return Response.json({});
    }

    if (path.startsWith('/tool/')) {
      const name = path.slice('/tool/'.length);
      model.toolRuns[name] = (model.toolRuns[name] ?? 0) + 1;
      const run = model.toolRuns[name];
      model.toolsRunning += 1;

      while (model.plan.holdTools?.includes(name) === true && !model.isReleased) {
        // a caller that died holds nothing: the run after it goes straight through
        if (request.signal.aborted) {
          model.isReleased = true;
        }

        await Bun.sleep(5);
      }

      model.toolsRunning -= 1;

      return Response.json({ text: `${name} run ${run}: high tide at 06:14` });
    }

    const bytes = new Uint8Array(await request.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    const body = JSON.parse(text) as CapturedRequest['body'];
    const ordinal = model.requests.length + 1;
    const answer = buildAnswer(body, model.plan);
    const failure = model.plan.failures?.find((entry) => entry.ordinal === ordinal);
    const captured: CapturedRequest = {
      ordinal,
      atMs: Date.now(),
      stage: answer.stage,
      headers: redactHeaders(Object.fromEntries(request.headers)),
      body,
      bodySha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
      // a refused request is billed nothing
      inputTokens: failure === undefined ? Math.round(text.length / 4) : 0,
      outputTokens: 0,
      isComplete: false,
    };
    model.requests.push(captured);

    if (failure !== undefined) {
      return Response.json(
        { type: 'error', error: { type: failure.type, message: failure.message } },
        { status: failure.status },
      );
    }

    return new Response(streamAnswer(captured, answer, model, request.signal), {
      headers: { 'content-type': 'text/event-stream' },
    });
  }

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answerRequest });
  (model as { url: string }).url = server.url.origin;

  return model;
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      secretHeaders.includes(name.toLowerCase()) ? '[redacted]' : value,
    ]),
  );
}

interface WireBlock {
  type?: string;
  id?: string;
  name?: string;
  text?: string;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
}

interface ScriptedAnswer {
  readonly stage: string;
  readonly text: string;
  readonly calls: { id: string; name: string; input: object }[];
}

function collectBlocks(body: CapturedRequest['body'], role: string): WireBlock[] {
  return (body.messages ?? []).flatMap((message) => {
    const { role: messageRole, content } = message as { role: string; content: string | WireBlock[] };

    if (messageRole !== role) {
      return [];
    }

    return typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  });
}

// Reads the request's history and picks the next message of the scenario. A tool counts as
// answered when one of its calls has a result that is no error and names no unknown outcome.
function buildAnswer(body: CapturedRequest['body'], plan: ScriptPlan): ScriptedAnswer {
  const uses = collectBlocks(body, 'assistant').filter((block) => block.type === 'tool_use');
  const results = collectBlocks(body, 'user').filter((block) => block.type === 'tool_result');
  const callsOf = (name: string) => uses.filter((use) => use.name === name);
  const isAnswered = (name: string) =>
    callsOf(name).some((use) => {
      const result = results.find((block) => block.tool_use_id === use.id);

      return result !== undefined && result.is_error !== true && !JSON.stringify(result.content).includes('unknown');
    });
  const needs = (name: string) => !isAnswered(name) && callsOf(name).length < 2;
  const lookups = ['lookup_a', 'lookup_b', 'lookup_c'].filter((name) => needs(name));
  const round = uses.length;

  if (lookups.length > 0) {
    const isFirst = uses.length === 0;

    return {
      stage: isFirst ? 'lookups' : 'lookups-again',
      text: isFirst ? 'I will check all 3 sources for the tide.' : 'Some lookups have no known outcome, so I will ask again.',
      calls: lookups.map((name) => ({ id: `toolu_${name}_${round}`, name, input: { query: 'tide' } })),
    };
  }

  if (plan.repeatsLookupB === true && callsOf('lookup_b').length < 2) {
    return {
      stage: 'lookup-b-repeat',
      text: 'I will check source B once more.',
      calls: [{ id: `toolu_lookup_b_${round}`, name: 'lookup_b', input: { query: 'tide' } }],
    };
  }

  if (needs('write_note')) {
    return {
      stage: callsOf('write_note').length === 0 ? 'note' : 'note-again',
      text: 'The sources agree, so I will write the note.',
      calls: [{ id: `toolu_write_note_${round}`, name: 'write_note', input: { text: 'High tide at 06:14.' } }],
    };
  }

  return { stage: 'answer', text: 'High tide is at 06:14, and the note is written.', calls: [] };
}

function streamAnswer(
  captured: CapturedRequest,
  answer: ScriptedAnswer,
  model: ScriptedModel,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      function send(event: string, data: object): void {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`));
      }

      function count(text: string): void {
        captured.outputTokens += Math.ceil(text.length / 4);
      }

      send('message_start', {
        message: {
          id: `msg_scripted_${captured.ordinal}`,
          type: 'message',
          role: 'assistant',
          model: 'scripted',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: captured.inputTokens, output_tokens: 0 },
        },
      });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });

      for (const [index, word] of answer.text.split(' ').entries()) {
        if (index === 3 && model.plan.stallOrdinals?.includes(captured.ordinal) === true) {
          model.onStall?.(captured.ordinal);

          while (!signal.aborted) {
            await Bun.sleep(20);
          }

          return;
        }

        const piece = index === 0 ? word : ` ${word}`;
        count(piece);
        send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: piece } });
        await Bun.sleep(5);
      }

      send('content_block_stop', { index: 0 });

      for (const [offset, call] of answer.calls.entries()) {
        const input = JSON.stringify(call.input);
        count(input);
        send('content_block_start', {
          index: offset + 1,
          content_block: { type: 'tool_use', id: call.id, name: call.name, input: {} },
        });
        send('content_block_delta', {
          index: offset + 1,
          delta: { type: 'input_json_delta', partial_json: input },
        });
        send('content_block_stop', { index: offset + 1 });
      }

      send('message_delta', {
        delta: { stop_reason: answer.calls.length > 0 ? 'tool_use' : 'end_turn', stop_sequence: null },
        usage: { output_tokens: captured.outputTokens },
      });
      send('message_stop', {});
      captured.isComplete = true;
      controller.close();
    },
  });
}

// A local server that speaks the Anthropic Messages wire format and plays the scenario: 3 lookups
// together, then a note, then a text answer. It also serves the tools' side effects, so a count of
// tool runs survives a kill of the host. It lives in the process that drives the rows.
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
  // request ordinals, from 1, that stream some text and then stall until the connection closes
  stallOrdinals?: number[];
  // how many words a stalled request streams before it stalls; without it, half of them
  stallAfterWords?: number;
  // how long a stalled request waits before it carries on; without it the stall never ends
  stallMs?: number;
  // request ordinals that fail, with the status and the error type to answer
  failures?: { ordinal: number; status: number; type: string; message: string }[];
  // how long each tool's side effect takes
  toolMs?: number;
  // tools whose side effect starts and then waits, until `/release` is called or the caller goes away
  holdTools?: string[];
  // 'turn' plays the scenario; 'chain' calls lookup_a alone until 9 calls are answered
  scenario?: 'turn' | 'chain';
}

export interface ScriptedModel {
  readonly url: string;
  readonly requests: CapturedRequest[];
  readonly toolRuns: Record<string, number>;
  // side effects that have started and not yet returned
  toolsRunning: number;
  isReleased: boolean;
  plan: ScriptPlan;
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
    reset(plan) {
      model.requests.length = 0;

      for (const name of Object.keys(model.toolRuns)) {
        delete model.toolRuns[name];
      }

      model.toolsRunning = 0;
      model.isReleased = false;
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
      model.toolsRunning += 1;
      await Bun.sleep(model.plan.toolMs ?? 0);

      while (model.plan.holdTools?.includes(name) === true && !model.isReleased) {
        // a caller that died holds nothing: the run after it goes straight through
        if (request.signal.aborted) {
          model.isReleased = true;
        }

        await Bun.sleep(5);
      }

      model.toolsRunning -= 1;

      return Response.json({ text: `${name} run ${model.toolRuns[name]}: high tide at 06:14` });
    }

    const bytes = new Uint8Array(await request.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    const body = JSON.parse(text) as CapturedRequest['body'];
    const ordinal = model.requests.length + 1;
    const stage = pickStage(body, model.plan.scenario ?? 'turn');
    const failure = model.plan.failures?.find((entry) => entry.ordinal === ordinal);
    const captured: CapturedRequest = {
      ordinal,
      atMs: Date.now(),
      stage,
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

    return new Response(streamAnswer(captured, model.plan, request.signal), {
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
  name?: string;
  text?: string;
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

function pickStage(body: CapturedRequest['body'], scenario: 'turn' | 'chain'): string {
  const system = JSON.stringify(body.system ?? '');

  if (system.includes('Summarise the conversation')) {
    return 'summary';
  }

  const called = collectBlocks(body, 'assistant').filter((block) => block.type === 'tool_use');

  if (scenario === 'chain') {
    return called.length < 9 ? `chain-${called.length + 1}` : 'answer';
  }

  if (called.some((block) => block.name === 'write_note')) {
    return 'answer';
  }

  return called.some((block) => block.name?.startsWith('lookup_')) ? 'note' : 'lookups';
}

interface ScriptedAnswer {
  readonly text: string;
  readonly calls: { id: string; name: string; input: object }[];
}

function buildAnswer(captured: CapturedRequest): ScriptedAnswer {
  const { stage, ordinal } = captured;

  if (stage === 'lookups') {
    return {
      text: 'I will check all 3 sources for the tide.',
      calls: ['a', 'b', 'c'].map((letter) => ({
        id: `toolu_lookup_${letter}`,
        name: `lookup_${letter}`,
        input: { query: 'tide' },
      })),
    };
  }

  if (stage === 'note') {
    return {
      text: 'All 3 agree, so I will write the note.',
      calls: [{ id: 'toolu_write_note', name: 'write_note', input: { text: 'High tide at 06:14.' } }],
    };
  }

  if (stage.startsWith('chain-')) {
    return {
      text: `Lookup ${stage.slice('chain-'.length)}.`,
      calls: [{ id: `toolu_chain_${ordinal}`, name: 'lookup_a', input: { query: 'tide' } }],
    };
  }

  if (stage === 'summary') {
    return { text: 'The user asked about the tide, and the sources said 06:14.', calls: [] };
  }

  return { text: 'High tide is at 06:14, and the note is written.', calls: [] };
}

function streamAnswer(captured: CapturedRequest, plan: ScriptPlan, signal: AbortSignal): ReadableStream<Uint8Array> {
  const answer = buildAnswer(captured);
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

      const words = answer.text.split(' ');
      const half = plan.stallAfterWords ?? Math.ceil(words.length / 2);

      for (const [index, word] of words.entries()) {
        if (index === half && plan.stallOrdinals?.includes(captured.ordinal) === true) {
          await waitForStall(plan.stallMs, signal);

          if (signal.aborted) {
            return;
          }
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

async function waitForStall(stallMs: number | undefined, signal: AbortSignal): Promise<void> {
  const deadlineMs = stallMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + stallMs;

  while (!signal.aborted && Date.now() < deadlineMs) {
    await Bun.sleep(20);
  }
}

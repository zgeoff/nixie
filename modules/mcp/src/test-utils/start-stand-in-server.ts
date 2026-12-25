import { onTestFinished } from 'bun:test';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';

interface StandInCall {
  readonly input: JsonValue;
  readonly authorization: string;
}

interface StandInTool {
  // The tool as the server lists it, such as its name, its form and its hints.
  readonly listing: JsonObject;

  // The result of a call, which may repeat the header that carried the key.
  readonly answer: (call: StandInCall) => JsonObject;
}

interface StandInRequest {
  readonly method: string;

  // The tool that a call names, or null.
  readonly tool: string | null;
}

export interface StandInServer {
  readonly url: string;
  readonly origin: string;

  // Each request that carried the right key, in order.
  readonly requests: readonly StandInRequest[];

  // How many requests carried a wrong key or none.
  readonly countRefused: () => number;
}

interface StandInOptions {
  readonly key: string;
  readonly tools: readonly StandInTool[];
}

const requestSchema = z.object({
  id: z.number(),
  method: z.enum(['tools/list', 'tools/call']),
  params: z.object({ name: z.string().optional(), arguments: z.json().optional() }),
});

// An MCP server on loopback that takes one key and answers as the protocol's form with no session
// does: a listing as JSON, and a call as an event stream with a notice first. The test's end stops it.
export function startStandInServer(options: StandInOptions): StandInServer {
  const requests: StandInRequest[] = [];
  let refused = 0;

  const answerRequest = async (request: Request): Promise<Response> => {
    const authorization = request.headers.get('authorization');

    if (authorization !== `Bearer ${options.key}`) {
      refused += 1;

      return new Response('no', { status: 401 });
    }

    const sent: unknown = await request.json();

    const asked = requestSchema.parse(sent);
    const name = asked.params.name ?? null;

    // The protocol has a server refuse a request whose headers say something else than its body.
    if (
      request.headers.get('mcp-method') !== asked.method ||
      request.headers.get('mcp-name') !== name
    ) {
      return new Response('the headers and the body differ', { status: 400 });
    }

    requests.push({ method: asked.method, tool: name });

    if (asked.method === 'tools/list') {
      const tools = options.tools.map((tool) => tool.listing);
      const body = toEscapedJSON({ jsonrpc: '2.0', id: asked.id, result: { tools } });

      return new Response(body, { headers: { 'content-type': 'application/json' } });
    }

    const tool = options.tools.find((candidate) => candidate.listing['name'] === name);

    const reply =
      tool === undefined
        ? { error: { code: -32_602, message: `no tool ${String(name)}` } }
        : { result: tool.answer({ input: asked.params.arguments ?? null, authorization }) };

    const notice = { jsonrpc: '2.0', method: 'notifications/message', params: {} };

    const events = [notice, { jsonrpc: '2.0', id: asked.id, ...reply }].map(
      (event) => `event: message\ndata: ${toEscapedJSON(event)}\n\n`,
    );

    return new Response(events.join(''), { headers: { 'content-type': 'text/event-stream' } });
  };

  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(makeStopSite({ site }));

  const origin = `http://127.0.0.1:${String(site.port)}`;

  return { url: `${origin}/mcp`, origin, requests, countRefused: () => refused };
}

// JSON with each letter p as an escape, as a server may write it, so a value that a reader looks for in
// the bytes is there in another form.
function toEscapedJSON(value: unknown): string {
  // 112 is the code of p, a letter that no word of JSON itself has.
  const code = (112).toString(16).padStart(4, '0');

  return JSON.stringify(value).replaceAll('p', `\\u${code}`);
}

interface HeldSite {
  site: Bun.Server<undefined> | null;
}

// Bun 1.5 keeps each onTestFinished callback, and all it can reach, until the process ends. So the
// cleanup lets go of the server that it stops, whose tools can reach the test's whole host.
function makeStopSite(held: HeldSite): () => Promise<void> {
  return async () => {
    const site = held.site;

    held.site = null;

    await site?.stop(true);
  };
}

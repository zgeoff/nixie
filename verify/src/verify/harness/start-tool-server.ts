import { z } from 'zod';
import type { ToolServerState } from './types.ts';

export interface ToolServer {
  readonly origin: string;
  readonly url: string;

  // the token that it takes, which protects nothing
  readonly token: string;

  readonly connection: string;

  readonly readState: () => ToolServerState;
  readonly update: (state: ToolServerState) => void;
  readonly stop: () => Promise<void>;
}

export interface ToolServerOptions {
  // a certificate for localhost, because nixie renews a sign-in only over https
  readonly tls: { readonly cert: string; readonly key: string };

  // 0 takes a free port
  readonly port: number;
}

const TOKEN = 'a-made-up-token';

// It allows arguments that it doesn't name, which nixie passes on.
const waterForm = {
  type: 'object',
  properties: { bed: { type: 'string' }, flood: { type: 'boolean' } },
  additionalProperties: true,
};

const readBeds = {
  name: 'read_beds',
  description: 'Reads how dry each bed is.',
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: true },
};

const drawPlan = {
  name: 'draw_plan',
  description: 'Draws a plan of the beds.',
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: true },
};

const TOOLS = {
  on: [
    readBeds,
    drawPlan,
    { name: 'water_bed', description: 'Waters a bed.', inputSchema: waterForm },
  ],
  changed: [
    readBeds,
    { name: 'water_bed', description: 'Waters a bed for an hour.', inputSchema: waterForm },
    { name: 'open_vents', description: 'Opens the vents.', inputSchema: { type: 'object' } },
  ],
} as const;

const requestSchema = z.object({
  id: z.number(),
  method: z.string(),
  params: z.object({ name: z.string().optional() }).default({}),
});

export function startToolServer(options: ToolServerOptions): ToolServer {
  const running: { state: ToolServerState; tools: readonly object[] } = {
    state: 'on',
    tools: TOOLS.on,
  };

  const answerRequest = async (request: Request): Promise<Response> => {
    if (running.state === 'off') {
      return new Response('closed', { status: 503 });
    }

    const pathname = new URL(request.url).pathname;

    if (pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin] });
    }

    if (pathname === '/.well-known/oauth-authorization-server') {
      return Response.json({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        code_challenge_methods_supported: ['S256'],
      });
    }

    if (pathname === '/token') {
      return Response.json({
        access_token: TOKEN,
        refresh_token: 'a-made-up-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
      });
    }

    if (request.headers.get('authorization') !== `Bearer ${TOKEN}`) {
      return new Response('no token', { status: 401 });
    }

    const sent: unknown = await request.json();

    const asked = requestSchema.parse(sent);

    const result =
      asked.method === 'tools/list'
        ? { tools: running.tools }
        : { content: buildContent(asked.params.name ?? '') };

    return Response.json({ jsonrpc: '2.0', id: asked.id, result });
  };

  const server = Bun.serve({
    // nixie takes the IPv4 address of a name that has both, and the server would take the first.
    hostname: '127.0.0.1',
    port: options.port,
    tls: options.tls,
    fetch: answerRequest,
  });

  const origin = `https://localhost:${String(server.port)}`;
  const url = `${origin}/mcp`;

  return {
    origin,
    url,
    token: TOKEN,
    connection: JSON.stringify({
      name: 'greenhouse',
      url,
      about: 'Waters the beds and draws plans of them.',
      clientID: 'nixie-greenhouse',
      scopes: ['beds'],
    }),
    readState: () => running.state,
    update: (state) => {
      running.state = state;

      if (state !== 'off') {
        running.tools = TOOLS[state];
      }
    },
    stop: () => server.stop(true),
  };
}

// one point in size
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function buildContent(tool: string): readonly object[] {
  const text = { type: 'text', text: `The greenhouse did ${tool}.` };

  return tool === 'draw_plan'
    ? [text, { type: 'image', data: PNG, mimeType: 'image/png' }]
    : [text];
}

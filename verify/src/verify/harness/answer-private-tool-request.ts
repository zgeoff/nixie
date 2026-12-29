const TOKEN = 'a-made-up-token';

const waterBed = {
  name: 'water_bed',
  description: 'Waters a garden bed.',
  inputSchema: { type: 'object' },
  outputSchema: {
    type: 'object',
    properties: { amount: { type: 'number' } },
    required: ['amount'],
  },
};

export async function answerPrivateToolRequest(request: Request): Promise<Response> {
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/mcp') {
    return new Response(null, { status: 404 });
  }

  if (request.headers.get('authorization') !== `Bearer ${TOKEN}`) {
    return new Response(null, { status: 401 });
  }

  const asked: unknown = await request.json();

  if (typeof asked !== 'object' || asked === null || !('method' in asked)) {
    return new Response(null, { status: 400 });
  }

  if (asked.method === 'notifications/initialized') {
    return new Response(null, { status: 202 });
  }

  const id = 'id' in asked ? asked.id : null;

  if (asked.method === 'tools/list') {
    return Response.json({ jsonrpc: '2.0', id, result: { tools: [waterBed] } });
  }

  if (asked.method === 'initialize') {
    return Response.json({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'garden', version: '1' },
      },
    });
  }

  const params = 'params' in asked ? asked.params : null;

  if (
    asked.method === 'tools/call' &&
    typeof params === 'object' &&
    params !== null &&
    'name' in params &&
    params.name === waterBed.name
  ) {
    return Response.json({
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: 'The garden bed got two litres.' }],
        structuredContent: { amount: 'two litres' },
      },
    });
  }

  return Response.json({
    jsonrpc: '2.0',
    id,
    error: { code: -32_601, message: 'Method not found' },
  });
}

if (import.meta.main) {
  Bun.serve({ port: Number(process.argv[2]), fetch: answerPrivateToolRequest });
}

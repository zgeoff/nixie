import type { McpHttpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { Server, createMcpHandler } from '@modelcontextprotocol/server';

export interface StubDeferringToolServer {
  readonly config: McpHttpServerConfig;

  // the name of each tool that a call reached
  readonly calls: readonly string[];

  readonly stop: () => Promise<void>;
}

// Serves the tools of nixie's own server the way it lists them: `note_read` loads in full, and
// `note_archive` is marked to wait until the model searches for it.
export function startStubDeferringToolServer(): StubDeferringToolServer {
  const calls: string[] = [];
  const handler = createMcpHandler(() => createDeferringServer(calls));

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: (request) => handler.fetch(request),
  });

  return {
    config: { type: 'http', url: `http://127.0.0.1:${server.port}/mcp`, alwaysLoad: true },
    calls,
    stop: async () => {
      await handler.close();
      await server.stop(true);
    },
  };
}

// oxlint-disable-next-line typescript/no-deprecated -- the stub lists plain schemas, as nixie's endpoint does
function createDeferringServer(calls: string[]): Server {
  // oxlint-disable-next-line typescript/no-deprecated -- as above
  const server = new Server({ name: 'nixie', version: '0.0.0' }, { capabilities: { tools: {} } });

  server.setRequestHandler('tools/list', () => ({
    tools: [
      {
        name: 'note_read',
        description: 'Reads a note by its name.',
        inputSchema: { type: 'object' as const, properties: { name: { type: 'string' } } },
      },
      {
        name: 'note_archive',
        description: 'Moves a note into the archive.',
        inputSchema: { type: 'object' as const, properties: { name: { type: 'string' } } },
        _meta: { 'anthropic/alwaysLoad': false, 'anthropic/searchHint': 'archive a note' },
      },
    ],
  }));

  server.setRequestHandler('tools/call', (request) => {
    calls.push(request.params.name);

    return { content: [{ type: 'text' as const, text: `ran ${request.params.name}` }] };
  });

  return server;
}

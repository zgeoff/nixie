import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

type ServerInstance = McpSdkServerConfigWithInstance['instance'];

type ServerTransport = Parameters<ServerInstance['connect']>[0];

const response = z.object({ id: z.number(), result: z.unknown() });
const listedTool = z.looseObject({ name: z.string() });
const toolList = z.object({ tools: z.array(listedTool) });

// Speaks MCP to an in-process SDK server over a direct transport, the way Claude Code reaches it,
// with no MCP client package.
export async function connectServerClient(instance: ServerInstance) {
  const waiting = new Map<number, (result: unknown) => void>();

  let nextID = 1;

  const transport: ServerTransport = {
    start: () => Promise.resolve(),
    close: () => Promise.resolve(),
    send: (message) => {
      const parsed = response.safeParse(message);

      if (parsed.success) {
        waiting.get(parsed.data.id)?.(parsed.data.result);
      }

      return Promise.resolve();
    },
  };

  const request = (method: string, params: Record<string, unknown>): Promise<unknown> => {
    const id = nextID;

    nextID += 1;

    return new Promise((resolve) => {
      waiting.set(id, resolve);
      transport.onmessage?.({ jsonrpc: '2.0', id, method, params });
    });
  };

  await instance.connect(transport);

  await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'fake-claude-code', version: '0.0.0' },
  });

  transport.onmessage?.({ jsonrpc: '2.0', method: 'notifications/initialized' });

  return {
    listTools: async () => {
      const listed = await request('tools/list', {});

      return toolList.parse(listed).tools;
    },
    callTool: (name: string, input: Record<string, unknown>) =>
      request('tools/call', { name, arguments: input }),
  };
}

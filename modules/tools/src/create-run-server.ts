import { JSON_OBJECT_SCHEMA } from '@heynixie/log/records';
import type { ToolDeclaration } from '@heynixie/wire/loop';
import { Server } from '@modelcontextprotocol/server';
import type { ToolCallOptions } from './call-record/tool-call-options';
import { runToolCall } from './run-tool-call';
import { readLiveTools } from './tool-list/read-live-tools';
import { readToolDeclarations } from './tool-list/read-tool-declarations';
import type { ToolRun } from './types';

// oxlint-disable-next-line typescript/no-deprecated -- McpServer answers a call to a tool it does not list itself, so the scope stage would never see it
export function createRunServer(run: ToolRun, options: ToolCallOptions): Server {
  // oxlint-disable-next-line typescript/no-deprecated -- as above
  const server = new Server(
    { name: 'nixie', version: '0.0.0' },
    { capabilities: { tools: { listChanged: true } } },
  );

  server.setRequestHandler('tools/list', async () => {
    const listing = await readToolDeclarations(run, options);

    return { tools: listing.declarations.map((declaration) => toListedTool(declaration)) };
  });

  server.setRequestHandler('tools/call', async (request) => {
    const live = await readLiveTools(run, options);

    return runToolCall(
      {
        tool: request.params.name,
        input: JSON_OBJECT_SCHEMA.parse(request.params.arguments ?? {}),

        toolUseID: null,
      },
      { ...run, tools: live.names },
      options,
    );
  });

  return server;
}

function toListedTool(declaration: ToolDeclaration) {
  return {
    name: declaration.name,
    description: declaration.description,
    inputSchema: { ...declaration.inputSchema, type: 'object' as const },
  };
}

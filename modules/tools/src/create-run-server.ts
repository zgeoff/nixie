import { JSON_OBJECT_SCHEMA } from '@heynixie/log/records';
import type { ToolDeclaration } from '@heynixie/wire/loop';
import { Server } from '@modelcontextprotocol/server';
import type { ToolCallOptions } from './call-record/tool-call-options';
import { findToolHint } from './deferral/find-tool-hint';
import { isToolDeferred } from './deferral/is-tool-deferred';
import { runToolCall } from './run-tool-call';
import { readLiveTools } from './tool-list/read-live-tools';
import { readToolDeclarations } from './tool-list/read-tool-declarations';
import type { GuestToolRun } from './types';

// oxlint-disable-next-line typescript/no-deprecated -- McpServer answers a call to a tool it does not list itself, so the scope stage would never see it
export function createRunServer(guestRun: GuestToolRun, options: ToolCallOptions): Server {
  const { toolUseMetaKey, ...run } = guestRun;

  // oxlint-disable-next-line typescript/no-deprecated -- as above
  const server = new Server(
    { name: 'nixie', version: '0.0.0' },
    { capabilities: { tools: { listChanged: true } } },
  );

  server.setRequestHandler('tools/list', async () => {
    const declarations = await readToolDeclarations(run, options);

    return { tools: declarations.map((declaration) => toListedTool(declaration, options)) };
  });

  server.setRequestHandler('tools/call', async (request) => {
    const live = await readLiveTools(run, options);

    return runToolCall(
      {
        tool: request.params.name,
        input: JSON_OBJECT_SCHEMA.parse(request.params.arguments ?? {}),

        // oxlint-disable-next-line no-underscore-dangle -- _meta is the MCP field's name
        toolUseID: findToolUseID(request.params._meta, toolUseMetaKey),
      },
      { ...run, tools: live.names },
      options,
    );
  });

  return server;
}

function toListedTool(declaration: ToolDeclaration, options: ToolCallOptions) {
  return {
    name: declaration.name,
    description: declaration.description,
    inputSchema: { ...declaration.inputSchema, type: 'object' as const },
    ...buildDeferral(declaration.name, options),
  };
}

// The CLI leaves a tool with this key out of the request until the model loads it with a search,
// and ranks that search by the hint. A profile outside Claude runs without tool search, yet the CLI
// still marks such a tool as deferred, so the request rewriter strips the deferral there.
function buildDeferral(
  name: string,
  options: ToolCallOptions,
): { readonly _meta?: Record<string, unknown> } {
  if (!isToolDeferred(name, options.registry)) {
    return {};
  }

  const hint =
    options.toolGroups === undefined
      ? null
      : findToolHint(name, options.registry.serverIDs, options.toolGroups);

  return {
    _meta: {
      'anthropic/alwaysLoad': false,
      ...(hint === null ? {} : { 'anthropic/searchHint': hint }),
    },
  };
}

// The guest sends the model's tool-use ID on every tools/call, so the call's record joins its turn.
function findToolUseID(
  meta: Readonly<Record<string, unknown>> | undefined,
  key: string | null,
): string | null {
  const toolUseID = key === null ? undefined : meta?.[key];

  return typeof toolUseID === 'string' ? toolUseID : null;
}

// Checks which `_meta.itemId` the CLI puts on the MCP tool calls of one model response, whether
// a setting stops the model from returning parallel calls, and which setting turns the CLI's own
// automatic compaction off. A scripted stand-in serves the model API, so no request leaves this
// machine and no key is needed. The CLI runs with the Codex guest's own config and model catalog.
// Usage: bun probe-item-ids.ts [scenario ...]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
// @boundaries-ignore a spike imports the code it measures
import { buildCodexConfig } from '../../guests/codex/src/config/build-codex-config.ts';
// @boundaries-ignore a spike imports the code it measures
import { buildModelCatalog } from '../../guests/codex/src/config/build-model-catalog.ts';
import { type ScriptedReply, pickScriptedReply } from './pick-scripted-reply.ts';
import { runCodexAppServer } from './run-codex-app-server.ts';
import { type AppServer, type AppServerLauncher, startAppServer } from './start-app-server.ts';
import { type ToolServer, startToolServer } from './start-tool-server.ts';

const codexVersion = 'codex-cli 0.166.0';
const model = 'gpt-6-luna';
const persona = 'You are a terse assistant. Read notes only through the find_note tool.';

interface Scenario {
  readonly name: string;
  readonly script: readonly ScriptedReply[];

  // the `config` override map that `thread/start` carries, or null to send none
  readonly threadConfig: Record<string, unknown> | null;

  // fields laid over the guest's catalog entry for the model
  readonly catalogFields: Record<string, unknown>;
}

// past 244,800, the CLI's default compaction limit: 90% of the 272,000-token context window of the
// guest's catalog entry
const pastLimitTokens = 250_000;

// how long the tool server holds a call for the topic `slow`, which shows whether 2 calls overlap
const slowToolMs = 2000;

const parallelScript: readonly ScriptedReply[] = [
  {
    items: [
      { kind: 'call', callID: 'call_r1_slow', topic: 'slow' },
      { kind: 'call', callID: 'call_r1_garden', topic: 'garden' },
    ],
    inputTokens: 1000,
  },
  { items: [{ kind: 'call', callID: 'call_r2_tide', topic: 'tide' }], inputTokens: 1100 },
  { items: [{ kind: 'text', text: 'Slow, garden and tide are read.' }], inputTokens: 1200 },
];

const longScript: readonly ScriptedReply[] = [
  { items: [{ kind: 'call', callID: 'call_l1_garden', topic: 'garden' }], inputTokens: 1000 },
  { items: [{ kind: 'call', callID: 'call_l2_boat', topic: 'boat' }], inputTokens: pastLimitTokens },
  { items: [{ kind: 'call', callID: 'call_l3_tide', topic: 'tide' }], inputTokens: pastLimitTokens },
  { items: [{ kind: 'call', callID: 'call_l4_moon', topic: 'moon' }], inputTokens: pastLimitTokens },
  { items: [{ kind: 'text', text: 'All four notes are read.' }], inputTokens: pastLimitTokens },
];

const scenarios: readonly Scenario[] = [
  { name: 'item-ids-parallel', script: parallelScript, threadConfig: null, catalogFields: {} },
  {
    name: 'item-ids-mcp-parallel',
    script: parallelScript,
    threadConfig: { 'mcp_servers.nixie.supports_parallel_tool_calls': true },
    catalogFields: {},
  },
  {
    name: 'item-ids-mcp-no-tools',
    script: parallelScript,
    threadConfig: { 'mcp_servers.nixie.enabled_tools': [] },
    catalogFields: {},
  },
  {
    name: 'item-ids-catalog-serial',
    script: parallelScript,
    threadConfig: null,
    catalogFields: { supports_parallel_tool_calls: false },
  },
  { name: 'compaction-default', script: longScript, threadConfig: null, catalogFields: {} },
  {
    name: 'compaction-limit-huge',
    script: longScript,
    threadConfig: { model_auto_compact_token_limit: 9_000_000_000_000 },
    catalogFields: {},
  },
  {
    name: 'compaction-limit-zero',
    script: longScript,
    threadConfig: { model_auto_compact_token_limit: 0 },
    catalogFields: {},
  },
  {
    name: 'compaction-limit-negative',
    script: longScript,
    threadConfig: { model_auto_compact_token_limit: -1 },
    catalogFields: {},
  },
  {
    name: 'compaction-window-huge',
    script: longScript,
    threadConfig: { model_context_window: 9_000_000_000_000 },
    catalogFields: {},
  },
  {
    name: 'compaction-catalog-no-window',
    script: longScript,
    threadConfig: null,
    catalogFields: { context_window: null },
  },
];

// One request the stand-in model API received, and what it served.
interface Exchange {
  readonly path: string;
  readonly parallelToolCalls: unknown;
  readonly kind: 'scripted' | 'unscripted' | 'compaction' | 'other path';
  readonly servedCallIDs: readonly string[];

  // each tool the request offers, a namespaced one as `<namespace>/<name>`
  readonly toolNames: readonly string[];
  readonly reportedInputTokens: number | null;
  readonly body: unknown;
}

interface MockModel {
  readonly url: string;
  readonly exchanges: Exchange[];
  readonly stop: () => Promise<void>;
}

const namedTool = z.object({
  name: z.string(),
  tools: z.array(z.object({ name: z.string() })).optional(),
});
const requestFields = z.object({
  parallel_tool_calls: z.unknown(),
  tools: z.array(namedTool).optional(),
});

interface ProbeDeps {
  readonly host: { readonly home: string; readonly name: string };
  readonly launchAppServer: AppServerLauncher;
}

async function run(names: readonly string[], { host, launchAppServer }: ProbeDeps): Promise<void> {
  const version = (await Bun.$`codex --version`.text()).trim();

  if (version !== codexVersion) {
    throw new Error(`the probe pins ${codexVersion}; this host has ${version}`);
  }
  const known = scenarios.map((scenario) => scenario.name);

  if (names.some((name) => !known.includes(name))) {
    throw new Error(`pick scenarios from: ${known.join(', ')}`);
  }
  const chosen =
    names.length === 0 ? scenarios : scenarios.filter((scenario) => names.includes(scenario.name));

  for (const scenario of chosen) {
    await runScenario(scenario, { host, launchAppServer });
  }
}

async function runScenario(scenario: Scenario, deps: ProbeDeps): Promise<void> {
  const stateDir = resolve(import.meta.dir, '.state', scenario.name);
  const outDir = resolve(import.meta.dir, 'runs', scenario.name);
  const codexHome = join(stateDir, 'codex');
  const workDir = join(stateDir, 'work');
  const catalogPath = join(codexHome, 'model-catalog.json');

  rmSync(stateDir, { force: true, recursive: true });
  rmSync(outDir, { force: true, recursive: true });
  for (const dir of [codexHome, join(stateDir, 'home'), workDir, outDir]) {
    mkdirSync(dir, { recursive: true });
  }
  await Bun.$`git init -q`.cwd(workDir);
  const mock = startMockModel(scenario.script);
  const tools = startToolServer(slowToolMs);
  const catalog = buildModelCatalog(model);
  const entries = catalog.models.map((entry) => ({ ...entry, ...scenario.catalogFields }));
  let server: AppServer | undefined;

  writeFileSync(catalogPath, JSON.stringify({ models: entries }, null, 2));
  writeFileSync(
    join(codexHome, 'config.toml'),
    buildCodexConfig({
      model,
      effort: 'low',
      baseURL: `${mock.url}/v1`,
      toolsURL: tools.url,
      catalogPath,
      isChatGPTLogin: false,
      toolCallWaitMs: null,
    }),
  );
  try {
    server = await startAppServer(
      deps.launchAppServer(
        {
          CODEX_HOME: codexHome,
          HOME: join(stateDir, 'home'),
          PATH: process.env.PATH ?? '',
          OPENAI_API_KEY: 'placeholder',
          NIXIE_TOKEN: 'placeholder',
        },
        workDir,
      ),
      () => ({ error: { code: -32601, message: 'the probe answers no server request' } }),
    );
    const status = await runScriptedTurn(server, scenario, workDir);

    console.log(`${scenario.name}: ${status}`);
  } finally {
    await server?.stop();
    await mock.stop();
    await tools.stop();
    const write = (file: string, value: unknown): void => {
      // the secret scan reads a UUID beside a key name as a key, so the logs drop the cache key
      const text = JSON.stringify(value, null, 2)
        .replaceAll(stateDir, '<state>')
        .replaceAll(deps.host.home, '<home>')
        .replaceAll(deps.host.name, '<host>')
        .replaceAll(/"prompt_cache_key": "[^"]+"/gu, '"prompt_cache_key": "<cache_key>"');

      writeFileSync(join(outDir, file), `${text}\n`);
    };

    write('scenario.json', {
      name: scenario.name,
      threadConfig: scenario.threadConfig,
      catalogFields: scenario.catalogFields,
    });
    write('summary.json', buildSummary(mock.exchanges, tools, server?.log ?? []));
    write('model-api.json', mock.exchanges);
    write('mcp.json', tools.requests);
    write('rpc.json', server?.log ?? []);
  }
}

const threadResult = z.object({ thread: z.object({ id: z.string() }) });
const turnResult = z.object({ turn: z.object({ id: z.string() }) });
const turnCompleted = z.object({ turn: z.object({ id: z.string(), status: z.string() }) });

async function runScriptedTurn(
  server: AppServer,
  scenario: Scenario,
  workDir: string,
): Promise<string> {
  const thread = threadResult.parse(
    await server.request('thread/start', {
      model,
      cwd: workDir,
      baseInstructions: persona,
      ...(scenario.threadConfig ? { config: scenario.threadConfig } : {}),
    }),
  );
  const logStart = server.log.length;
  const turn = turnResult.parse(
    await server.request('turn/start', {
      threadId: thread.thread.id,
      input: [{ type: 'text', text: 'Read the notes I named.', text_elements: [] }],
    }),
  );
  const completed = await server.waitFor('turn/completed', logStart, (params) => {
    return turnCompleted.safeParse(params).data?.turn.id === turn.turn.id;
  });

  return turnCompleted.parse(completed.params).turn.status;
}

// The stand-in for the model API: each request to `/v1/responses` gets the next scripted reply,
// streamed as the Responses API streams it.
function startMockModel(script: readonly ScriptedReply[]): MockModel {
  const exchanges: Exchange[] = [];
  let left = script;
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  async function answerRequest(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    const body: unknown = request.method === 'POST' ? await request.json() : null;
    const fields = requestFields.safeParse(body);
    const parallelToolCalls = fields.success ? fields.data.parallel_tool_calls : undefined;
    const toolNames = (fields.data?.tools ?? []).flatMap((tool) =>
      tool.tools ? tool.tools.map((inner) => `${tool.name}/${inner.name}`) : [tool.name],
    );

    if (!path.endsWith('/responses')) {
      exchanges.push({
        path,
        parallelToolCalls,
        kind: 'other path',
        servedCallIDs: [],
        toolNames,
        reportedInputTokens: null,
        body,
      });
      return Response.json({ error: { message: 'the mock serves only /v1/responses' } }, { status: 404 });
    }

    // the CLI's own compaction asks for a summary with no tools offered; it takes no scripted reply
    const isCompaction = toolNames.length === 0;
    const picked = isCompaction
      ? { reply: null, rest: left }
      : pickScriptedReply(left, parallelToolCalls !== false);
    const fallbackText = isCompaction ? 'Checkpoint: the notes are being read.' : 'Done.';

    left = picked.rest;
    const reply = picked.reply ?? { items: [{ kind: 'text', text: fallbackText }], inputTokens: 2000 };

    exchanges.push({
      path,
      parallelToolCalls,
      kind: isCompaction ? 'compaction' : picked.reply ? 'scripted' : 'unscripted',
      servedCallIDs: reply.items.flatMap((item) => (item.kind === 'call' ? [item.callID] : [])),
      toolNames,
      reportedInputTokens: reply.inputTokens,
      body,
    });
    return new Response(formatReplyStream(reply, exchanges.length), {
      headers: { 'content-type': 'text/event-stream' },
    });
  }

  return {
    url: `http://127.0.0.1:${server.port}`,
    exchanges,
    stop: async () => {
      await server.stop(true);
    },
  };
}

function formatReplyStream(reply: ScriptedReply, index: number): string {
  const responseID = `resp_mock_${index}`;
  const items = reply.items.map((item, position) =>
    item.kind === 'call'
      ? {
          type: 'function_call',
          id: `fc_${item.callID}`,
          status: 'completed',
          call_id: item.callID,
          namespace: 'mcp__nixie',
          name: 'find_note',
          arguments: JSON.stringify({ topic: item.topic }),
        }
      : {
          type: 'message',
          id: `msg_mock_${index}_${position}`,
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: item.text, annotations: [] }],
        },
  );
  const outputTokens = 20;
  const events = [
    { type: 'response.created', response: { id: responseID } },
    ...items.flatMap((item, position) => [
      { type: 'response.output_item.added', output_index: position, item },
      { type: 'response.output_item.done', output_index: position, item },
    ]),
    {
      type: 'response.completed',
      response: {
        id: responseID,
        usage: {
          input_tokens: reply.inputTokens,
          input_tokens_details: { cached_tokens: 0 },
          output_tokens: outputTokens,
          output_tokens_details: { reasoning_tokens: 0 },
          total_tokens: reply.inputTokens + outputTokens,
        },
      },
    },
  ];

  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

const toolCallBody = z.object({
  method: z.literal('tools/call'),
  params: z.object({
    arguments: z.object({ topic: z.string() }),
    _meta: z.record(z.string(), z.unknown()).optional(),
  }),
});
const logEntry = z.object({ method: z.string(), params: z.unknown() });
const itemParams = z.object({ item: z.object({ type: z.string(), id: z.string() }) });

// Matches each MCP tool call to the model response that carried it, and lists the app-server
// notifications and item types the turn produced.
function buildSummary(
  exchanges: readonly Exchange[],
  tools: ToolServer,
  log: readonly unknown[],
): object {
  const calls = tools.requests.flatMap((request) => {
    const parsed = z.object({ receivedAtMs: z.number(), body: toolCallBody }).safeParse(request);

    if (!parsed.success) {
      return [];
    }
    const meta = parsed.data.body.params._meta ?? {};
    const callID = meta.callId;
    const responseIndex = exchanges.findIndex((exchange) =>
      exchange.servedCallIDs.some((served) => served === callID),
    );

    return [
      {
        topic: parsed.data.body.params.arguments.topic,
        metaKeys: Object.keys(meta).toSorted(),
        callId: callID,
        itemId: meta.itemId,
        modelRequest: responseIndex === -1 ? null : responseIndex + 1,
        receivedAtMs: parsed.data.receivedAtMs,
      },
    ];
  });
  const notifications = log.flatMap((entry) => {
    const parsed = logEntry.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
  const methodCounts: Record<string, number> = {};

  for (const notification of notifications) {
    methodCounts[notification.method] = (methodCounts[notification.method] ?? 0) + 1;
  }
  return {
    modelRequests: exchanges.map((exchange, index) => ({
      request: index + 1,
      path: exchange.path,
      kind: exchange.kind,
      parallelToolCalls: exchange.parallelToolCalls,
      servedCallIDs: exchange.servedCallIDs,
      toolNames: exchange.toolNames,
      reportedInputTokens: exchange.reportedInputTokens,
    })),
    calls,
    methodCounts,
    completedItemTypes: notifications.flatMap((notification) => {
      const parsed = itemParams.safeParse(notification.params);
      return notification.method === 'item/completed' && parsed.success
        ? [parsed.data.item.type]
        : [];
    }),
  };
}

const { positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true });

await run(positionals, {
  host: { home: homedir(), name: hostname() },
  launchAppServer: runCodexAppServer,
});

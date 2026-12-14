import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from '@heynixie/logger';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { runApprovedCall } from './approved-call/run-approved-call';
import { settleOpenCall } from './call-record/settle-open-call';
import type { ToolCallOptions } from './call-record/tool-call-options';
import { createRunServer } from './create-run-server';
import { runToolCall } from './run-tool-call';
import { collectSearchableTools } from './search/collect-searchable-tools';
import { collectTranscriptToolNames } from './search/collect-transcript-tool-names';
import { toolSearchName } from './search/constants';
import { pickUnloadedRefusal } from './search/pick-unloaded-refusal';
import { readLiveTools } from './tool-list/read-live-tools';
import { readStepToolDeclarations } from './tool-list/read-step-tool-declarations';
import { readToolDeclarations } from './tool-list/read-tool-declarations';
import { collectHeldToolNames } from './tool-name/collect-held-tool-names';
import { findHeldToolName } from './tool-name/find-held-tool-name';
import { toSDKToolName } from './tool-name/to-sdk-tool-name';
import type { GuestToolRun, RunEndpoint, StepCallHooks, ToolEndpoint, ToolRun } from './types';

export interface ToolEndpointOptions extends Omit<ToolCallOptions, 'queuedWaitMs'> {
  readonly socketDir: string;

  readonly queuedWaitMs?: number;

  readonly logger: Logger;
}

export async function startToolEndpoint(options: ToolEndpointOptions): Promise<ToolEndpoint> {
  await mkdir(options.socketDir, { recursive: true, mode: 0o700 });

  const callOptions: ToolCallOptions = { ...options, queuedWaitMs: options.queuedWaitMs ?? 10_000 };

  const runs = new Map<string, RunEndpoint>();

  // Bun's server stop unlinks its socket path even after another process bound that path, so a
  // stale nixie that stops would remove the new one's socket. The writer epoch keeps each process's
  // names apart, and the endpoints of one process agree on a run's name.
  const getSocketPath = (runID: string) =>
    join(options.socketDir, buildSocketName(`${String(options.log.writer.epoch)}:${runID}`));

  return {
    readDeclarations: async (tools) => {
      await options.registry.prepareTaskRun(tools);

      return readToolDeclarations({ tools }, callOptions);
    },
    startRun: async (run) => {
      // a source lists its servers first, so the run reads the newest pins; it never rejects
      await options.registry.prepareTaskRun(run.tools);

      if (runs.has(run.runID)) {
        throw new Error(`the run ${run.runID} already has a tool endpoint`);
      }

      const names = collectHeldToolNames(
        run.tools,
        options.registry.toolNames,
        options.registry.serverIDs,
      );

      // The endpoint keeps the names as listed and reads the registry again at each request, so a
      // name that holds no tool now holds it once it registers. The warning marks a name that
      // holds nothing yet.
      for (const tool of names.unknown) {
        options.logger('tools.run_tool_unknown', { runID: run.runID, tool }, 'warn');
      }

      const endpoint = startRunEndpoint({
        run,
        socketPath: getSocketPath(run.runID),
        options: callOptions,
        onStop: () => {
          runs.delete(run.runID);
        },
      });

      runs.set(run.runID, endpoint);

      return endpoint;
    },

    getToolTarget: (sandbox) => ({ path: getSocketPath(sandbox.owner) }),
    stop: async () => {
      await Promise.all([...runs.values()].map((endpoint) => endpoint.stop()));
    },
  };
}

// A Unix socket path has a length limit, so the name is a fixed-length hash.
function buildSocketName(key: string): string {
  return `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.sock`;
}

interface RunEndpointSpec {
  readonly run: GuestToolRun;
  readonly socketPath: string;
  readonly options: ToolCallOptions;
  readonly onStop: () => void;
}

type EndpointHandler = ReturnType<typeof createMcpHandler>;

function startRunEndpoint(spec: RunEndpointSpec): RunEndpoint {
  const token = randomBytes(32).toString('base64url');
  const state = { isRevoked: false };

  const stepRuns = new Map<string, GuestToolRun>();

  const handlers = new Map<string, EndpointHandler>([
    [token, createMcpHandler(() => createRunServer(spec.run, spec.options))],
  ]);

  const server = Bun.serve({
    unix: spec.socketPath,
    fetch: makeRunFetch((authorization) =>
      state.isRevoked ? null : findTokenHandler(handlers, authorization),
    ),

    // A listen stream stays open for the whole run, and a call can outlast any idle limit.
    idleTimeout: 0,
  });

  return {
    runID: spec.run.runID,
    token,
    socketPath: spec.socketPath,
    target: { path: spec.socketPath },
    startStep: makeStepStarter(spec, { handlers, stepRuns }),
    runApproved: (stepToken, request) => {
      const stepRun = stepRuns.get(stepToken);

      if (stepRun === undefined || state.isRevoked) {
        return Promise.reject(new Error('the step of this token has stopped, so it runs no call'));
      }

      const { toolUseMetaKey: _key, ...run } = stepRun;

      const names = collectHeldToolNames(
        run.tools,
        spec.options.registry.toolNames,
        spec.options.registry.serverIDs,
      );

      return runApprovedCall(request, { ...run, tools: [...names.held] }, spec.options);
    },
    readTools: (stepToken, toolSearch) => {
      const run = readStepRun(stepRuns, stepToken, state.isRevoked);

      return readStepToolDeclarations(run, spec.options, toolSearch);
    },
    runCall: async (stepToken, request, step) => {
      const run = readStepRun(stepRuns, stepToken, state.isRevoked);

      const live = await readLiveTools(run, spec.options);

      const search = step.toolSearch;
      const names = collectTranscriptToolNames(live.names, search);

      // the model calls a tool by the name it reads, and the records name it by nixie's own
      const tool = findHeldToolName(request.tool, names) ?? request.tool;
      const refusal = pickUnloadedRefusal(toSDKToolName(tool), search);

      return runToolCall(
        { ...request, tool, toolUseID: null, ...(refusal === null ? {} : { refusal }) },
        {
          ...run,
          tools: names,
          turnStepKeys: step.turnStepKeys,
          requireUncut: step.requireUncut,
          ...(search === undefined || tool !== toolSearchName
            ? {}
            : {
                searchableTools: collectSearchableTools(search.deferred, live.names, spec.options),
              }),
        },
        buildStepCallOptions(spec.options, step),
      );
    },
    settleCall: async (stepToken, called, step) => {
      const run = readStepRun(stepRuns, stepToken, state.isRevoked);

      await settleOpenCall(
        called,
        { ...run, turnStepKeys: step.turnStepKeys, requireUncut: step.requireUncut },
        buildStepCallOptions(spec.options, step),
      );
    },
    stop: async () => {
      if (state.isRevoked) {
        return;
      }

      state.isRevoked = true;

      spec.onStop();

      const stopped = [...handlers.values()];

      handlers.clear();
      stepRuns.clear();

      await Promise.all(stopped.map((handler) => handler.close()));
      await server.stop(true);

      await rm(spec.socketPath, { force: true });
    },
  };
}

type FindHandler = (authorization: string | null) => EndpointHandler | null;

// The MCP handler's response goes back unread, so each chunk of a stream reaches the guest as the
// server writes it: Claude Code waits for the listen stream's acknowledgement before it lists tools.
function makeRunFetch(findHandler: FindHandler): (request: Request) => Promise<Response> {
  return (request) => {
    const handler = findHandler(request.headers.get('authorization'));

    if (handler === null) {
      return Promise.resolve(
        new Response('unauthorized', { status: 401, headers: { 'www-authenticate': 'Bearer' } }),
      );
    }

    if (new URL(request.url).pathname !== '/mcp') {
      return Promise.resolve(new Response('not found', { status: 404 }));
    }

    return handler.fetch(request);
  };
}

function findTokenHandler(
  handlers: ReadonlyMap<string, EndpointHandler>,
  authorization: string | null,
): EndpointHandler | null {
  for (const [token, handler] of handlers) {
    if (isRunToken(authorization, token)) {
      return handler;
    }
  }

  return null;
}

function isRunToken(authorization: string | null, token: string): boolean {
  const presented = Buffer.from(authorization ?? '');
  const expected = Buffer.from(`Bearer ${token}`);

  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

interface StepTokens {
  readonly handlers: Map<string, EndpointHandler>;
  readonly stepRuns: Map<string, GuestToolRun>;
}

function makeStepStarter(spec: RunEndpointSpec, tokens: StepTokens): RunEndpoint['startStep'] {
  return (stepRunID, session, taskRun) => {
    const token = randomBytes(32).toString('base64url');

    const stepRun: GuestToolRun = {
      ...spec.run,
      stepRunID,
      ...(session === undefined ? {} : { session }),
      ...(taskRun === undefined ? {} : { taskRun }),
    };

    const handler = createMcpHandler(() => createRunServer(stepRun, spec.options));

    tokens.handlers.set(token, handler);
    tokens.stepRuns.set(token, stepRun);

    return {
      token,
      stop: async () => {
        tokens.stepRuns.delete(token);

        if (tokens.handlers.delete(token)) {
          await handler.close();
        }
      },
    };
  };
}

// A token of a step that has stopped, or of a run whose endpoint stopped, runs no call.
function readStepRun(
  stepRuns: ReadonlyMap<string, GuestToolRun>,
  stepToken: string,
  isRevoked: boolean,
): ToolRun {
  const stepRun = stepRuns.get(stepToken);

  if (stepRun === undefined || isRevoked) {
    throw new Error('the step of this token has stopped, so it runs no call');
  }

  const { toolUseMetaKey: _key, ...run } = stepRun;

  return run;
}

// A step's call writes its result's input beside the result, and checks the step's own cut after the
// lease in each write. With no lease check, a keyed call is refused before it writes anything.
function buildStepCallOptions(options: ToolCallOptions, step: StepCallHooks): ToolCallOptions {
  const requireStepHeld = options.requireStepHeld;

  return {
    ...options,
    queue: {
      ...options.queue,
      waitForOutcome: (id, timeoutMs) => options.queue.waitForOutcome(id, timeoutMs, step.signal),
    },
    writeBesideResult: step.writeBesideResult,
    ...(step.skillsSeen === undefined ? {} : { skillsSeen: step.skillsSeen }),
    ...(requireStepHeld === undefined
      ? {}
      : {
          requireStepHeld: async (tx, run) => {
            await requireStepHeld(tx, run);

            await step.requireUncut(tx);
          },
        }),
  };
}

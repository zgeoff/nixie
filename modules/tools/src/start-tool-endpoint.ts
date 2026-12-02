import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from '@heynixie/logger';
import { findWorkerRunID } from '@heynixie/sandbox';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { runApprovedCall } from './approved-call/run-approved-call';
import type { CallPlaces } from './call-place/create-call-places';
import { createCallPlaces } from './call-place/create-call-places';
import type { ToolCallOptions } from './call-record/tool-call-options';
import { createRunServer } from './create-run-server';
import { collectHeldToolNames } from './tool-name/collect-held-tool-names';
import type { GuestToolRun, RunEndpoint, ToolEndpoint } from './types';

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

    // A worker's sandbox is owned by its worker run, whose tool run takes the run's UUID.
    getToolTarget: (sandbox) => ({
      path: getSocketPath(findWorkerRunID(sandbox.owner) ?? sandbox.owner),
    }),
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
  const stepPlacesByToken = new Map<string, CallPlaces>();

  const places = createCallPlaces({
    keepsSession: spec.run.keepsSession,
    sessionKey: null,
    runKey: spec.run.runID,
  });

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
    startStep: makeStepStarter(spec, { handlers, stepRuns, stepPlacesByToken }),
    runApproved: (stepToken, request) => {
      const stepRun = stepRuns.get(stepToken);

      if (stepRun === undefined || state.isRevoked) {
        return Promise.reject(new Error('the step of this token has stopped, so it runs no call'));
      }

      const {
        toolUseMetaKey: _key,
        keepsSession: _keepsSession,
        parent: _parent,
        ...run
      } = stepRun;

      const names = collectHeldToolNames(
        run.tools,
        spec.options.registry.toolNames,
        spec.options.registry.serverIDs,
      );

      return runApprovedCall(request, { ...run, tools: [...names.held] }, spec.options);
    },
    openGuestTurn: places.openGuestTurn,
    readCallPlace: places.readCallPlace,
    stop: async () => {
      if (state.isRevoked) {
        return;
      }

      state.isRevoked = true;

      places.close();
      spec.onStop();

      for (const stepPlaces of stepPlacesByToken.values()) {
        stepPlaces.close();
      }

      const stopped = [...handlers.values()];

      handlers.clear();
      stepRuns.clear();
      stepPlacesByToken.clear();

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
  readonly stepPlacesByToken: Map<string, CallPlaces>;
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

    // A call looks only among the tool uses of its own token, so a tool-use ID that a later turn
    // reuses never finds an earlier turn's response.
    const places = createCallPlaces({
      keepsSession: spec.run.keepsSession,
      sessionKey: session?.key ?? null,
      runKey: stepRunID,
    });

    tokens.handlers.set(token, handler);
    tokens.stepRuns.set(token, stepRun);
    tokens.stepPlacesByToken.set(token, places);

    return {
      token,
      openGuestTurn: places.openGuestTurn,
      readCallPlace: places.readCallPlace,
      stop: async () => {
        places.close();
        tokens.stepRuns.delete(token);
        tokens.stepPlacesByToken.delete(token);

        if (tokens.handlers.delete(token)) {
          await handler.close();
        }
      },
    };
  };
}

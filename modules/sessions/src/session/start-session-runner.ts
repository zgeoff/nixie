import type { CredentialStore } from '@heynixie/credentials';
import type { Logger } from '@heynixie/logger';
import { bindHarness, grantModelSecret } from '@heynixie/models';
import type { Harness, ModelRole, ResolvedProfile } from '@heynixie/models';
import type { GuestCommand, Sandbox, SandboxAdapter, SandboxLimits } from '@heynixie/sandbox';
import type { TasksContext } from '@heynixie/tasks/task';
import type {
  GuestTurnPlace,
  RunEndpoint,
  ToolEndpoint,
  ToolRunModel,
} from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { createWorkerSandbox } from '../utils/create-worker-sandbox';
import { isContextOverflow } from '../utils/is-context-overflow';
import type { StepCapturePort } from '../utils/open-step-capture';
import { openStepCapture } from '../utils/open-step-capture';
import { runGuestTurn } from '../utils/run-guest-turn';

export interface SessionRunnerOptions {
  readonly context: TasksContext;

  readonly profile: ResolvedProfile;
  readonly store: CredentialStore;
  readonly sandboxes: SandboxAdapter;
  readonly tools: Pick<ToolEndpoint, 'startRun'>;
  readonly toolNames: readonly string[];

  readonly taskID: string;
  readonly image: string;
  readonly limits: SandboxLimits;
  readonly command: GuestCommand;

  // the turn-input log, and the role its roles list names this runner by
  readonly turnInputs?: StepCapturePort;
  readonly captureRole: ModelRole;

  readonly log: Logger;
}

export interface SessionInput {
  readonly systemPrompt: string;
  readonly prompt: string;
  readonly signal: AbortSignal;

  readonly stepRunID: string;
}

export interface SessionUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

export interface SessionRunner {
  readonly model: ToolRunModel;

  readonly runSession: (session: SessionInput) => Promise<SessionUsage>;
  readonly stop: () => Promise<void>;
}

export async function startSessionRunner(options: SessionRunnerOptions): Promise<SessionRunner> {
  const harness = bindHarness(options.profile.profile);

  const secret = await grantModelSecret(options.profile, harness, options);

  const worker = await createWorkerSandbox({
    sandboxes: options.sandboxes,
    image: options.image,
    owner: options.taskID,
    limits: options.limits,
    modelGrant: harness.buildGrant(secret),
    log: options.log,
  });

  const model: ToolRunModel = {
    model: options.profile.profile.model,
    profile: options.profile.profile.id,
  };

  const endpoint = await options.tools.startRun({
    runID: options.taskID,
    thread: options.taskID,
    logThread: options.taskID,
    tools: options.toolNames,
    model,
    toolUseMetaKey: harness.toolUseMetaKey,
    keepsSession: harness.session !== null,
  });

  return {
    model,
    runSession: (session) =>
      runSession({ ...options, harness, sandbox: worker.sandbox, endpoint }, session),
    stop: () => endpoint.stop(),
  };
}

interface SessionRun extends SessionRunnerOptions {
  readonly harness: Harness;
  readonly sandbox: Sandbox;

  readonly endpoint: Pick<RunEndpoint, 'startStep'>;
}

async function runSession(run: SessionRun, session: SessionInput): Promise<SessionUsage> {
  const route = await run.sandbox.toolRoute();

  invariant(route, 'the session sandbox has no tool route');

  // A tool call under the step's token carries the step's run ID, so a write that a step's lease
  // guards can refuse a call from a step that lost its task.
  const step = run.endpoint.startStep(session.stepRunID);

  try {
    return await runStepSession(run, session, {
      url: route.url,
      token: step.token,
      place: step.openGuestTurn(),
    });
  } finally {
    await step.stop();
  }
}

interface SessionTools {
  readonly url: string;
  readonly token: string;
  readonly place: GuestTurnPlace;
}

async function runStepSession(
  run: SessionRun,
  session: SessionInput,
  tools: SessionTools,
): Promise<SessionUsage> {
  const profile = run.profile.profile;

  const capture = await openStepCapture(run.turnInputs, {
    step: { taskID: run.taskID, stepRunID: session.stepRunID },
    profile,
    role: run.captureRole,
    isRewritten: run.harness.rewritesRequests,
  });

  const calls = { count: 0 };

  try {
    return await runCapturedSession(run, session, {
      tools,
      baseURL: capture.baseURL,
      calls,
    });
  } finally {
    await capture.close({ callFrames: calls.count });
  }
}

interface CapturedSession {
  readonly tools: SessionTools;
  readonly baseURL: string;
  readonly calls: { count: number };
}

async function runCapturedSession(
  run: SessionRun,
  session: SessionInput,
  captured: CapturedSession,
): Promise<SessionUsage> {
  const harness = run.harness;
  const { place, ...tools } = captured.tools;

  const turn = await runGuestTurn({
    harness,
    sandbox: run.sandbox,
    command: run.command,
    turn: {
      type: 'turn',
      profile: {
        ...harness.toTurnProfile('one-off'),
        baseURL: captured.baseURL,
      },
      tools,
      ...(harness.capabilities.has('resume') ? { resume: null } : {}),
      systemPrompt: session.systemPrompt,
      limits: { modelCalls: null, toolCallWaitMs: harness.toolCallWaitMs },
      input: [{ uuid: crypto.randomUUID(), text: session.prompt }],
    },
    messages: [],
    signal: session.signal,
    onCall: () => {
      captured.calls.count += 1;

      return Promise.resolve();
    },
    place,
  });

  if (turn.failure !== null || turn.ended.length === 0) {
    throw new Error(
      `the ${run.taskID} session failed: ${turn.failure?.reason ?? 'no result'}: ${turn.failure?.detail ?? ''}`,
    );
  }

  requireTrustedEnd(run.taskID, turn.ended);

  return countSessionUsage(turn.ended);
}

type EndedFrame = Awaited<ReturnType<typeof runGuestTurn>>['ended'][number];

function requireTrustedEnd(taskID: string, ended: readonly EndedFrame[]): void {
  if (ended.some((frame) => isContextOverflow(frame))) {
    throw new Error(`the ${taskID} session's context passed its window`);
  }

  if (ended.some((frame) => frame.isError === true)) {
    throw new Error(`the ${taskID} session ended at a model API error`);
  }
}

function countSessionUsage(ended: readonly EndedFrame[]): SessionUsage {
  const countTotal = (pick: (usage: EndedFrame['usage']) => number) =>
    ended.reduce((total, frame) => total + pick(frame.usage), 0);

  return {
    inputTokens: countTotal((usage) => usage.inputTokens),
    outputTokens: countTotal((usage) => usage.outputTokens),
    cacheReadTokens: countTotal((usage) => usage.cacheReadTokens),
    cacheWriteTokens: countTotal((usage) => usage.cacheWriteTokens),
  };
}

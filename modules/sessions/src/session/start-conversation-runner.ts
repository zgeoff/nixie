import type { CompactionSettings } from '@heynixie/compaction';
import type { CredentialStore } from '@heynixie/credentials';
import {
  bindHarness,
  grantModelSecret,
  probeStoredKeyMissing,
  readStoredFingerprint,
} from '@heynixie/models';
import type { Harness, ModelMeter, ResolvedProfile } from '@heynixie/models';
import type { Sandbox } from '@heynixie/sandbox';
import type { RunStep, TaskMessaging, TasksContext } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { ToolEndpoint, ToolRunModel } from '@heynixie/tools/definition';
import { buildLoopHarness } from '../loop/build-loop-harness';
import { probeForgetFinished } from '../loop/probe-forget-finished';
import { runConversationStep } from '../step/run-conversation-step';
import type {
  ConversationMemory,
  ConversationMemorySettings,
  ConversationRun,
  ImageTally,
  LoopHarness,
  LoopSettings,
  SessionCleanupCause,
} from '../types';
import { buildRoutedModel } from '../utils/build-routed-model';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import { createAbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import type { KeyedHold } from '../utils/create-keyed-hold';
import { createKeyedHold } from '../utils/create-keyed-hold';
import { makeSessionGuard } from '../utils/make-session-guard';
import type { StepCapturePort } from '../utils/open-step-capture';
import { sessionImageBudget } from '../utils/session-image-budget';
import { buildDefaultStatus } from './build-default-status';
import { runSessionCleanup } from './run-session-cleanup';
import type { ConversationSandboxSpec } from './setup-conversation-sandbox';
import { setupConversationSandbox } from './setup-conversation-sandbox';

export interface ConversationRunnerOptions {
  readonly context: TasksContext;

  readonly profile: ResolvedProfile;
  readonly store: CredentialStore;

  // the profile's harness record; a test passes a stand-in for a harness with no session
  readonly harness?: Harness;
  readonly sandboxes: ConversationSandboxSpec['sandboxes'];
  readonly tools: Pick<ToolEndpoint, 'startRun'>;

  readonly toolNames: readonly string[];

  readonly readToolGroups?: NonNullable<ConversationRun['readToolGroups']>;
  readonly image: string;
  readonly limits: ConversationSandboxSpec['limits'];
  readonly command: ConversationRun['command'];

  readonly getDefinitions: ConversationRun['getDefinitions'];
  readonly readTurnNote?: NonNullable<ConversationRun['readTurnNote']>;
  readonly loadOrPinSkillCatalog?: NonNullable<ConversationRun['loadOrPinSkillCatalog']>;

  readonly status?: ConversationRun['status'];

  readonly memory: () => ConversationMemory;

  // the owner's name comes from the config, so the caller always names it
  readonly memorySettings: Partial<Omit<ConversationMemorySettings, 'ownerName'>> &
    Pick<ConversationMemorySettings, 'ownerName'>;

  readonly compaction?: Partial<CompactionSettings>;

  readonly defaultZone?: string;

  readonly messaging: TaskMessaging;

  readonly imageBudget?: ImageTally;

  readonly turnInputs?: StepCapturePort;

  // set when every model request goes through the gateway, which counts it under its sandbox
  readonly gateway?: ModelMeter;

  readonly clearFetchPauses: ConversationRun['clearFetchPauses'];

  readonly inStepActions?: NonNullable<ConversationRun['inStepActions']>;

  // what the loop step needs, which a profile whose harness record has roles requires
  readonly loop?: LoopSettings;

  // set with spendStop: each step checks the turn count and the stop before its turn
  readonly spend?: NonNullable<ConversationRun['spend']>;

  readonly log: ConversationSandboxSpec['log'];
}

export interface ConversationRunner {
  readonly runStep: RunStep;

  readonly cleanupSessions: (cause: SessionCleanupCause) => Promise<void>;

  // ends every wait of a session cleanup, which the server calls when a shutdown begins
  readonly stopCleanups: () => void;
  readonly stop: () => Promise<void>;
}

export async function startConversationRunner(
  options: ConversationRunnerOptions,
): Promise<ConversationRunner> {
  const harness = options.harness ?? bindHarness(options.profile.profile);

  const model: ToolRunModel = {
    model: options.profile.profile.model,
    profile: options.profile.profile.id,
  };

  const endpoint = await options.tools.startRun({
    runID: conversationTaskID,
    thread: conversationTaskID,
    logThread: conversationTaskID,
    tools: options.toolNames,
    model,
    toolUseMetaKey: harness.toolUseMetaKey,
  });

  const shutdown = new AbortController();

  const stopCleanups = () => {
    shutdown.abort(new Error('nixie is stopping'));
  };

  const session = makeSessionGuard(shutdown.signal);

  // The run holds the sandbox that the model key's grant made, so a replaced stored key makes a new
  // run on a new sandbox. A stored key that no one has added yet leaves the runner with no run, so
  // nixie starts and the admin page can add the key.
  const abandoned = createAbandonedSandboxes(options.log);

  const hold: KeyedHold<ConversationRun> = createKeyedHold(
    () => readStoredFingerprint(options.store, options.profile),
    () => createRun({ options, harness, endpoint, model, session, loop, abandoned }),
  );

  // A guest whose stop never ended, or a forget of a loop thread, takes its sandbox with it, and
  // the next step makes a new run in a new sandbox, whether or not the removal has ended.
  const retireSandbox = (sandbox: Pick<Sandbox, 'id' | 'destroy'>) => {
    hold.drop();
    abandoned.remove(sandbox);
  };

  const loop = buildLoopHarness(harness, options.profile.profile, options, {
    remove: retireSandbox,
    isAbandoned: abandoned.isAbandoned,
  });

  try {
    if (!(await probeStoredKeyMissing(options.store, options.profile))) {
      await hold.read();
    }
  } catch (error) {
    await endpoint.stop();

    throw error;
  }

  return {
    runStep: async (input) => {
      if (input.taskID !== conversationTaskID) {
        throw new Error(`the conversation runner runs the conversation only, not ${input.taskID}`);
      }

      // a loop step that ends before its turn, a failed spend check included, ends held after a
      // forget finished; the loop step's own check replaces this one
      if (loop !== undefined) {
        input.holdEndingsWhen((tx) => probeForgetFinished(tx, input.startSequence));
      }

      const run = await hold.read();

      return runConversationStep(run, input);
    },
    cleanupSessions: async (cause) => {
      const run = await hold.readHeld();

      try {
        await runSessionCleanup(
          {
            context: options.context,
            harness,
            sandbox: run?.sandbox ?? null,
            retireSandboxes: async () => {
              const listed = await options.sandboxes.list(conversationTaskID);

              for (const sandbox of [...(run === null ? [] : [run.sandbox]), ...listed]) {
                retireSandbox(sandbox);
              }
            },
            command: options.command,
            session,
            clearFetchPauses: options.clearFetchPauses,
          },
          cause,
        );
      } finally {
        // A reply can hold the images of what the forget removed, and a turn then reads the
        // record. The cleanup waits for the running step, which can still keep one, so this follows.
        options.inStepActions?.replies.clear();
      }
    },
    stopCleanups,
    stop: () => {
      stopCleanups();

      return endpoint.stop();
    },
  };
}

interface RunInput {
  readonly options: ConversationRunnerOptions;
  readonly harness: Harness;
  readonly endpoint: ConversationRun['endpoint'];
  readonly model: ToolRunModel;
  readonly session: ConversationRun['session'];
  readonly loop: LoopHarness | undefined;
  readonly abandoned: AbandonedSandboxes;
}

const defaultMemorySettings: Omit<ConversationMemorySettings, 'ownerName'> = {
  rebuildTokens: 30_000,
  agentNames: [],
};

const defaultCompaction: CompactionSettings = {
  threshold: 0.8,
  headsUp: 0.7,
  summaryTokens: 2000,
};

async function createRun(input: RunInput): Promise<ConversationRun> {
  const { loop: _, ...options } = input.options;

  const secret = await grantModelSecret(options.profile, input.harness, options);

  const sandbox = await setupConversationSandbox(
    { ...options, harness: input.harness, isAbandoned: input.abandoned.isAbandoned },
    secret,
  );

  const routed = buildRoutedModel({
    isRouted: options.gateway !== undefined,
    profile: options.profile,
    turnProfile: input.harness.toTurnProfile('kept'),
    sandboxName: sandbox.id,
  });

  return {
    ...options,
    profile: routed.profile,
    frame: { kind: 'conversation' },
    sandbox,
    endpoint: input.endpoint,
    model: input.model,
    harness: input.harness,
    turnProfile: routed.turnProfile,
    memorySettings: { ...defaultMemorySettings, ...options.memorySettings },
    compaction: { ...defaultCompaction, ...options.compaction },
    status: options.status ?? buildDefaultStatus(),

    defaultZone: options.defaultZone ?? 'UTC',
    messaging: options.messaging,
    imageBudget: options.imageBudget ?? sessionImageBudget,
    session: input.session,
    ...(input.loop === undefined ? {} : { loop: input.loop }),
  };
}

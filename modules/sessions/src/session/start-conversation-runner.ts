import type { CompactionSettings } from '@heynixie/compaction';
import type { CredentialStore } from '@heynixie/credentials';
import { bindHarness, grantModelSecret } from '@heynixie/models';
import type { Harness, ResolvedProfile } from '@heynixie/models';
import type { SpendGateway } from '@heynixie/spend';
import type { RunStep, TaskMessaging, TasksContext } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { ToolEndpoint, ToolRunModel } from '@heynixie/tools/definition';
import { runConversationStep } from '../step/run-conversation-step';
import type {
  ConversationMemory,
  ConversationMemorySettings,
  ConversationRun,
  ImageTally,
  SessionCleanupCause,
} from '../types';
import { buildRoutedModel } from '../utils/build-routed-model';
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
  readonly image: string;
  readonly limits: ConversationSandboxSpec['limits'];
  readonly command: ConversationRun['command'];

  readonly getDefinitions: ConversationRun['getDefinitions'];
  readonly readTurnNote?: NonNullable<ConversationRun['readTurnNote']>;
  readonly loadOrPinSkillCatalog?: NonNullable<ConversationRun['loadOrPinSkillCatalog']>;

  readonly status?: ConversationRun['status'];

  readonly memory: () => ConversationMemory;
  readonly memorySettings?: Partial<ConversationMemorySettings>;

  readonly compaction?: Partial<CompactionSettings>;

  readonly defaultZone?: string;

  readonly messaging?: TaskMessaging;

  readonly imageBudget?: ImageTally;

  readonly turnInputs?: StepCapturePort;

  // set when every model request goes through the gateway, which counts it under its sandbox
  readonly gateway?: SpendGateway;

  readonly clearFetchPauses: ConversationRun['clearFetchPauses'];

  readonly inStepActions?: NonNullable<ConversationRun['inStepActions']>;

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

const defaultMemorySettings: ConversationMemorySettings = {
  rebuildTokens: 30_000,
  ownerName: 'the owner',
  agentNames: [],
};

const defaultCompaction: CompactionSettings = {
  threshold: 0.8,
  headsUp: 0.7,
  summaryTokens: 2000,
};

const defaultMessaging: TaskMessaging = {
  directory: [],
  unlisted: [],
  hopLimit: 20,
  ownerName: 'the owner',
  agentName: null,
};

export async function startConversationRunner(
  options: ConversationRunnerOptions,
): Promise<ConversationRunner> {
  const harness = options.harness ?? bindHarness(options.profile.profile);

  const secret = await grantModelSecret(options.profile, harness, options);
  const sandbox = await setupConversationSandbox({ ...options, harness }, secret);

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

  const routed = buildRoutedModel({
    isRouted: options.gateway !== undefined,
    profile: options.profile,
    turnProfile: harness.toTurnProfile('kept'),
    sandboxName: sandbox.id,
  });

  const shutdown = new AbortController();

  const stopCleanups = () => {
    shutdown.abort(new Error('nixie is stopping'));
  };

  const run: ConversationRun = {
    ...options,
    profile: routed.profile,
    frame: { kind: 'conversation' },
    sandbox,
    endpoint,
    model,
    harness,
    turnProfile: routed.turnProfile,
    memorySettings: { ...defaultMemorySettings, ...options.memorySettings },
    compaction: { ...defaultCompaction, ...options.compaction },
    status: options.status ?? buildDefaultStatus(),

    defaultZone: options.defaultZone ?? 'UTC',
    messaging: options.messaging ?? defaultMessaging,
    imageBudget: options.imageBudget ?? sessionImageBudget,
    session: makeSessionGuard(shutdown.signal),
  };

  return {
    runStep: (input) => {
      if (input.taskID !== conversationTaskID) {
        return Promise.reject(
          new Error(`the conversation runner runs the conversation only, not ${input.taskID}`),
        );
      }

      return runConversationStep(run, input);
    },
    cleanupSessions: (cause) => runSessionCleanup(run, cause),
    stopCleanups,
    stop: () => {
      stopCleanups();

      return endpoint.stop();
    },
  };
}

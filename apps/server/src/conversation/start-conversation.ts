import type { CompactionSettings } from '@heynixie/compaction';
import type { Logger } from '@heynixie/logger';
import type { ModelCredentials, ModelsConfig } from '@heynixie/models';
import { bindHarness, resolveModelCredentials, resolveRoleProfile } from '@heynixie/models';
import type { SandboxAdapter, SandboxImageKey } from '@heynixie/sandbox';
import { sandboxSizes } from '@heynixie/sandbox';
import type { ConversationMemory } from '@heynixie/sessions/memory';
import type { ConversationRunner, ConversationRunnerOptions } from '@heynixie/sessions/runner';
import {
  buildGuestCommand,
  getHarnessImage,
  startConversationRunner,
} from '@heynixie/sessions/runner';
import type { TaskMessaging, TasksContext } from '@heynixie/tasks/task';
import type { ToolEndpoint } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';

export interface ConversationOptions {
  readonly context: TasksContext;
  readonly models: ModelsConfig;
  readonly credentials: ModelCredentials;
  readonly sandboxes: SandboxAdapter;
  readonly tools: Pick<ToolEndpoint, 'startRun'>;
  readonly toolNames: readonly string[];

  readonly readToolGroups?: ConversationRunnerOptions['readToolGroups'];

  readonly images: Readonly<Partial<Record<SandboxImageKey, string>>>;

  readonly getDefinitions: ConversationRunnerOptions['getDefinitions'];

  readonly readTurnNote?: ConversationRunnerOptions['readTurnNote'];

  readonly loadOrPinSkillCatalog?: ConversationRunnerOptions['loadOrPinSkillCatalog'];

  readonly status?: ConversationRunnerOptions['status'];

  readonly memory: () => ConversationMemory;
  readonly memorySettings: ConversationRunnerOptions['memorySettings'];

  readonly compaction?: CompactionSettings;

  readonly defaultZone?: string;

  readonly messaging: TaskMessaging;

  readonly turnInputs?: ConversationRunnerOptions['turnInputs'];

  readonly clearFetchPauses: ConversationRunnerOptions['clearFetchPauses'];

  readonly gateway?: ConversationRunnerOptions['gateway'];

  readonly inStepActions?: ConversationRunnerOptions['inStepActions'];

  readonly loop?: ConversationRunnerOptions['loop'];

  readonly log: Logger;
}

export function startConversation(options: ConversationOptions): Promise<ConversationRunner> {
  const credentials = resolveModelCredentials(
    options.models,
    options.credentials.resolveCredential,
  );

  const profile = resolveRoleProfile(options.models, 'conversation');
  const resolved = credentials[profile.id];

  invariant(resolved, `the conversation profile ${profile.id} was never resolved`);

  const harness = bindHarness(profile);
  const conversationRow = harness.sizeRows.conversation;

  // the models config refuses the conversation role on a harness that serves no conversation
  invariant(conversationRow, `the ${harness.id} harness serves no conversation`);

  return startConversationRunner({
    context: options.context,
    profile: resolved,
    store: options.credentials.store,
    harness,
    sandboxes: options.sandboxes,
    tools: options.tools,
    toolNames: options.toolNames,
    ...(options.readToolGroups === undefined ? {} : { readToolGroups: options.readToolGroups }),
    image: getHarnessImage(options.images, harness.imageKey),
    limits: sandboxSizes[conversationRow],
    command: buildGuestCommand(options.sandboxes, harness.guest),
    getDefinitions: options.getDefinitions,
    ...(options.readTurnNote === undefined ? {} : { readTurnNote: options.readTurnNote }),
    ...(options.loadOrPinSkillCatalog === undefined
      ? {}
      : { loadOrPinSkillCatalog: options.loadOrPinSkillCatalog }),
    ...(options.status === undefined ? {} : { status: options.status }),
    memory: options.memory,
    memorySettings: options.memorySettings,
    ...(options.compaction === undefined ? {} : { compaction: options.compaction }),
    ...(options.defaultZone === undefined ? {} : { defaultZone: options.defaultZone }),
    messaging: options.messaging,
    ...(options.turnInputs === undefined ? {} : { turnInputs: options.turnInputs }),
    ...(options.gateway === undefined ? {} : { gateway: options.gateway }),
    clearFetchPauses: options.clearFetchPauses,
    ...(options.inStepActions === undefined ? {} : { inStepActions: options.inStepActions }),
    ...(options.loop === undefined ? {} : { loop: options.loop }),
    log: options.log,
  });
}

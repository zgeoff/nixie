import type { Sandbox } from '@heynixie/sandbox';
import type { RunEndpoint } from '@heynixie/tools/definition';
import { buildHeldSessionGuard } from '../held/build-held-session-guard';
import { buildLoopHarness } from '../loop/build-loop-harness';
import { buildDefaultStatus } from '../session/build-default-status';
import type { ConversationRun } from '../types';
import { buildRoutedModel } from '../utils/build-routed-model';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import { sessionImageBudget } from '../utils/session-image-budget';
import type { CallBudget } from './create-call-budget';
import type { StartedRun } from './read-started-run';
import type { SandboxRunnerOptions } from './sandbox-runner-options';

export interface TaskRunParts {
  readonly run: StartedRun;
  readonly budget: CallBudget;
  readonly endpoint: RunEndpoint;
  readonly sandbox: Sandbox;
  readonly invalidated: AbortSignal;
  readonly abandoned: AbandonedSandboxes;
}

// No one watches a task turn, so a model that loops on tool calls stops at this many calls.
const taskModelCallLimit = 100;

export function buildTaskRun(options: SandboxRunnerOptions, parts: TaskRunParts): ConversationRun {
  const routed = buildRoutedModel({
    isRouted: options.gateway !== undefined,
    profile: parts.run.profile,
    turnProfile: parts.run.harness.toTurnProfile('kept'),
    sandboxName: parts.sandbox.id,
  });

  const skills = options.skills;

  return {
    context: options.context,
    frame:
      parts.run.call === null
        ? { kind: 'task', startedBy: parts.run.startedBy, report: parts.run.options.report }
        : {
            kind: 'call',
            callID: parts.run.call.callID,
            seedThrough: parts.run.call.seedThrough,
            prompt: options.calls?.prompt ?? '',
          },
    ...(parts.run.sinceSequence === null ? {} : { sinceSequence: parts.run.sinceSequence }),
    profile: routed.profile,
    harness: parts.run.harness,
    turnProfile: routed.turnProfile,
    sandbox: parts.sandbox,
    endpoint: parts.endpoint,
    model: parts.run.model,
    command: parts.run.command,
    modelCallLimit: taskModelCallLimit,
    onModelCall: parts.budget.onCall,
    ...(options.turnInputs === undefined ? {} : { turnInputs: options.turnInputs }),
    getDefinitions: () =>
      parts.run.options.persona === 'default'
        ? options.getDefinitions()
        : { ...options.getDefinitions(), persona: '', personaHash: '' },
    status: buildDefaultStatus(),
    ...(skills === undefined || parts.run.skills.length === 0
      ? {}
      : {
          loadOrPinSkillCatalog: (taskID: string) =>
            skills.readCatalog({
              thread: taskID,
              list: parts.run.skills,
              contextWindow: parts.run.harness.contextWindow,
            }),
        }),
    ...(parts.run.options.memory === 'none' ? {} : { memory: options.memory }),
    memorySettings: options.memorySettings,
    compaction: options.compaction,
    defaultZone: options.defaultZone,
    ...(options.readConnectionStatus === undefined
      ? {}
      : { readConnectionStatus: options.readConnectionStatus }),
    messaging: options.messaging,
    imageBudget: sessionImageBudget,
    session: buildHeldSessionGuard(parts.invalidated),
    clearFetchPauses: options.clearFetchPauses,
    ...(options.inStepActions === undefined ? {} : { inStepActions: options.inStepActions }),
    ...(options.spend === undefined ? {} : { spend: options.spend }),
    ...buildTaskLoop(options, parts),
    log: options.log,
  };
}

// An abandoned sandbox is one the task's imp never uses again, so its next step makes a new one.
function buildTaskLoop(
  options: SandboxRunnerOptions,
  parts: TaskRunParts,
): Pick<ConversationRun, 'loop'> {
  const loop = buildLoopHarness(
    parts.run.harness,
    parts.run.profile.profile,
    options,
    parts.abandoned,
  );

  return loop === undefined ? {} : { loop };
}

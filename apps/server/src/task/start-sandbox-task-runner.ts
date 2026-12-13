import { buildCallStepHooks } from '@heynixie/calls';
import type { Connections } from '@heynixie/connections/runtime';
import type { StartedMemoryStore } from '@heynixie/memory';
import type { LoopSettings, SandboxRunner } from '@heynixie/sessions/runner';
import { startSandboxRunner } from '@heynixie/sessions/runner';
import { buildTurnStop } from '@heynixie/spend';
import { makeInStepActions } from '../action/make-in-step-actions';
import { runJobConnectionStatus } from '../connection/run-job-connection-status';
import type { CallsPart } from '../part/start-calls-part';
import { toImageNames } from '../sandbox/to-image-names';
import { readSkillCatalog } from '../skill/read-skill-catalog';
import type { ServerParts } from '../types';
import { buildTaskMessaging } from '../utils/build-task-messaging';
import { toSessionDefinitions } from '../utils/to-session-definitions';
import { buildRunToolOptions } from './build-run-tool-options';

// the parts the runner reads besides the server's own
export interface SandboxTaskRunnerUses {
  readonly memory: () => StartedMemoryStore;
  readonly calls: CallsPart | null;
  readonly connections: Connections | null;
  readonly loop: LoopSettings;
}

export async function startSandboxTaskRunner(
  parts: ServerParts,
  uses: SandboxTaskRunnerUses,
): Promise<SandboxRunner> {
  const calls = uses.calls;
  const connections = uses.connections;
  const toolNames = parts.tools.definitions.map((definition) => definition.name);

  if (calls?.context.speech?.attach) {
    const direct = parts.tools.definitions
      .filter(
        (tool) =>
          tool.execution === 'direct' &&
          tool.name !== 'call.ring' &&
          (tool.loaded === true ||
            tool.name === 'log.read' ||
            tool.name === 'task.start' ||
            tool.name.startsWith('calendar.') ||
            tool.name.startsWith('time.')),
      )
      .map((tool) => tool.name);

    direct.push('call.hang_up');

    calls.context.runtime.readTools = () =>
      parts.tools.endpoint.readDeclarations?.(direct) ?? Promise.resolve([]);
  }

  const runner = await startSandboxRunner({
    context: parts.context,
    models: parts.config.models,
    credentials: parts.credentials,
    sandboxes: parts.tools.adapter,
    images: toImageNames(parts.images),
    tools: parts.tools.endpoint,
    getDefinitions: () => toSessionDefinitions(parts.inForce.read()),
    memory: uses.memory,
    memorySettings: {
      rebuildTokens: parts.config.memory.rebuildTokens,
      ownerName: parts.config.owner.name,
      agentNames: parts.config.agent.names,
    },
    ...buildRunToolOptions(parts),
    compaction: parts.config.compaction,
    defaultZone: parts.config.time.default_zone,
    ...(connections === null
      ? {}
      : {
          readConnectionStatus: (pinned, timeZone) =>
            runJobConnectionStatus(connections, pinned, timeZone),
        }),
    messaging: buildTaskMessaging(parts.config),
    turnInputs: parts.turnInputs,
    ...(parts.spend === null ? {} : { gateway: parts.spend.gateway }),
    ...(parts.spendContext === null ? {} : { spend: buildTurnStop(parts.spendContext) }),
    skills: {
      readCatalog: (query) =>
        readSkillCatalog(
          {
            log: parts.context.log,
            readInForce: () => parts.inForce.read(),
            skills: parts.config.skills,
          },
          query,
        ),
    },
    clearFetchPauses: parts.tools.webFetch.clearPauses,
    inStepActions: makeInStepActions(parts),
    loop: uses.loop,
    log: parts.log,
    ...(calls === null
      ? {}
      : {
          calls: buildCallStepHooks(calls.context, toolNames),
        }),
  });

  await parts.cleanup.defer(() => runner.stop());

  return runner;
}

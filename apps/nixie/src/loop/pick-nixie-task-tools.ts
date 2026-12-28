import type { AgentSurface } from '@heynixie/agent';
import type { Feature } from '@heynixie/kernel';
import { pickTaskTools } from '@heynixie/tasks';
import type { TaskTool } from '@heynixie/tasks';
import { NIXIE_TRIGGERS, TASKS_FEATURE } from '../start/constants.ts';
import type { NixieReach } from './build-nixie-assistant.ts';
import { collectNixieOperations } from './collect-nixie-operations.ts';

interface TaskToolSources {
  readonly reach: Pick<NixieReach, 'forKind' | 'listFeatures' | 'listGrantable'>;

  // The threads service's own operations, which no installed feature declares.
  readonly threadsOwner: Pick<Feature, 'operations'>;
  readonly surfaces: readonly AgentSurface[];
}

// The tools that the standard distribution may give a task now.
export function pickNixieTaskTools(sources: TaskToolSources): readonly TaskTool[] {
  const features = sources.reach.listFeatures();

  return pickTaskTools({
    grantable: sources.reach.listGrantable(),
    usable: sources.reach.forKind(TASKS_FEATURE),
    triggers: NIXIE_TRIGGERS,
    operations: collectNixieOperations([...features, sources.threadsOwner]),
    features,
    surfaces: sources.surfaces,
  });
}

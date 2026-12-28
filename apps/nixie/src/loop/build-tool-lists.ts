import type { AgentSurface } from '@heynixie/agent';
import type { Feature } from '@heynixie/kernel';
import { pickTaskTools, pickToolName } from '@heynixie/tasks';
import { CONVERSATION_FEATURE, NIXIE_TRIGGERS, TASKS_FEATURE } from '../start/constants.ts';
import { CONTEXT_COVERS } from './constants.ts';

export interface ToolListNeeds {
  readonly forKind: (kind: string) => readonly string[];
  readonly listGrantable: () => readonly string[];
  readonly listFeatures: () => readonly Feature[];

  // The threads service's own feature, which is none of those installed.
  readonly threadsFeature: Pick<Feature, 'operations'>;
  readonly surfaces: readonly AgentSurface[];
}

// The tools that a task and a thread of the conversation may each be given, as they stand now.
export function buildToolLists(needs: ToolListNeeds) {
  const collectOperations = (features: readonly Feature[]) =>
    Object.fromEntries(
      [...features, needs.threadsFeature].flatMap((feature) => Object.entries(feature.operations)),
    );

  const listColumnTools = (
    kind: string,
    grantable: readonly string[],
    usable: readonly string[],
  ) => {
    const features = needs.listFeatures();

    return pickTaskTools({
      kind,
      grantable,
      usable,
      triggers: NIXIE_TRIGGERS,
      operations: collectOperations(features),
      features,
      surfaces: needs.surfaces,
    });
  };

  return {
    collectOperations,
    listTools: () =>
      listColumnTools(TASKS_FEATURE, needs.listGrantable(), needs.forKind(TASKS_FEATURE)),

    // What a thread of the conversation may be narrowed to.
    listThreadTools: () => {
      const column = needs.forKind(CONVERSATION_FEATURE);

      return listColumnTools(CONVERSATION_FEATURE, column, column).map((tool) =>
        Object.assign(tool, {
          covers: [...(tool.covers ?? []), ...(CONTEXT_COVERS[tool.operation] ?? [])],
        }),
      );
    },
    toToolName: (operation: string) =>
      pickToolName(operation, collectOperations(needs.listFeatures())),
  };
}

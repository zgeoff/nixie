import { hasTriggerField } from '@heynixie/agent';
import type { AgentSurface, SurfaceHost } from '@heynixie/agent';
import { createFixedTools } from './fixed-list/create-fixed-tools.ts';
import { createStepTools } from './on-demand/create-step-tools.ts';
import type { ToolSurfaceOptions } from './types.ts';

// The operations a thread may use, each as a tool for its model. The list is read on each call, so an
// operation or a trigger added to a thread's reach appears with no change here.
export function createToolSurface(options: ToolSurfaceOptions): AgentSurface {
  return {
    operations: [],
    open: (host) => {
      const triggered = collectTriggered(host, options.startsLoaded);

      if (triggered.length > 0) {
        throw new Error(
          `startsLoaded names ${triggered.join(', ')}, which takes a trigger, so its form changes as triggers come and go: take it out of startsLoaded`,
        );
      }

      const parts = { host, startsLoaded: options.startsLoaded };

      return {
        forStep: (step, stepOptions) =>
          stepOptions?.list === 'fixed'
            ? createFixedTools(parts, step)
            : createStepTools(parts, step),
      };
    },
  };
}

function collectTriggered(
  host: SurfaceHost,
  startsLoaded: ToolSurfaceOptions['startsLoaded'],
): readonly string[] {
  return startsLoaded === 'all'
    ? []
    : startsLoaded.filter((operation) =>
        hasTriggerField(host.findOperation(operation)?.input ?? {}),
      );
}

import type { AssistantTools, SurfaceHost, ToolStep, ToolSurface, ToolUse } from '@heynixie/agent';
import { createWordingFaults } from './create-wording-faults.ts';
import { createFixedTools } from './fixed-list/create-fixed-tools.ts';
import { buildToolSpecs } from './list/build-tool-specs.ts';
import { createToolWords } from './list/create-tool-words.ts';
import { readOffered } from './list/read-offered.ts';
import { makeMessageWording } from './messages/make-message-wording.ts';
import { runToolUse } from './results/run-tool-use.ts';
import { hasTriggerField } from './schema/has-trigger-field.ts';
import type { SurfaceParts, ToolSurfaceOptions } from './types.ts';

// The operations a thread may use, as tools for its model, and the words of what became of each tool
// use and of each message. The list is read on each call, so an operation or a trigger added to a
// thread's reach appears with no change here.
export function createToolSurface(host: SurfaceHost, options: ToolSurfaceOptions): AssistantTools {
  const triggered = collectTriggered(host, options.startsLoaded);

  if (triggered.length > 0) {
    throw new Error(
      `startsLoaded names ${triggered.join(', ')}, which takes a trigger, so its form changes as triggers come and go: take it out of startsLoaded`,
    );
  }

  const parts: SurfaceParts = {
    host,
    options,
    faults: createWordingFaults(options.log),
    tools: createToolWords(host, options),
  };

  return {
    forStep: (step, stepOptions) =>
      stepOptions?.list === 'fixed' ? createFixedTools(parts, step) : createStepTools(parts, step),
    wordMessage: makeMessageWording(parts),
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

function createStepTools(parts: SurfaceParts, step: ToolStep): ToolSurface {
  const useTool = (use: ToolUse) => runToolUse(parts, step, use);

  return {
    readTools: async (asked) => {
      const offered = await readOffered(parts, step, asked.wired);

      return {
        loaded: buildToolSpecs(
          parts,
          offered.map((tool) => tool.listing),
        ),
      };
    },
    use: useTool,
    findOperation: (name) => parts.tools.findTool(step.capability, name)?.operation ?? null,
  };
}

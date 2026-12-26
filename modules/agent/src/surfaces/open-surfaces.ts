import type { ToolOutcome, ToolSpec, ToolStep, ToolSurface, ToolUse } from '../types.ts';
import { hasTriggerField } from '../words/schema/has-trigger-field.ts';
import { createWordingFaults } from './create-wording-faults.ts';
import { hideOperations } from './hide-operations.ts';
import { listOthersOperations } from './list-others-operations.ts';
import { buildToolSpecs } from './list/build-tool-specs.ts';
import { createToolWords } from './list/create-tool-words.ts';
import { foldCatalog } from './list/fold-catalog.ts';
import { isStartingLoaded } from './list/is-starting-loaded.ts';
import { readOffered } from './list/read-offered.ts';
import { makeMessageWording } from './messages/make-message-wording.ts';
import { rememberOffered } from './remember-offered.ts';
import { renderListingForm } from './render/render-listing-form.ts';
import { buildInvalidOutcome } from './results/build-invalid-outcome.ts';
import { readInstructions } from './results/read-instructions.ts';
import { runToolUse } from './results/run-tool-use.ts';
import { runUncutUse } from './results/run-uncut-use.ts';
import type {
  AgentSurface,
  OfferingParts,
  OpenedSurfaces,
  StartsLoaded,
  SurfaceHost,
  SurfaceOptions,
  SurfaceStep,
  ToolListOptions,
  WordsHost,
} from './types.ts';

// Opens each surface as nixie starts, and joins their tools into one list in the same order. The
// words, the instruction gate and the run of each tool use stay here, so every surface has the same.
export function openSurfaces(
  host: WordsHost,
  options: SurfaceOptions,
  surfaces: readonly AgentSurface[],
): OpenedSurfaces {
  const missing = surfaces
    .flatMap((surface) => surface.operations)
    .filter((operation) => host.findListing(operation) === null);

  if (missing.length > 0) {
    throw new Error(
      `a surface keeps ${missing.join(', ')} to itself, which no feature brings: correct the surface's operations`,
    );
  }

  const triggered = collectTriggered(host, options.startsLoaded);

  if (triggered.length > 0) {
    throw new Error(
      `startsLoaded names ${triggered.join(', ')}, which takes a trigger, so its form changes as triggers come and go: take it out of startsLoaded`,
    );
  }

  const parts: OfferingParts = {
    startsLoaded: options.startsLoaded,
    host,
    options,
    faults: createWordingFaults(host.log),
    tools: createToolWords(host, options),
  };

  const surfaceHost: SurfaceHost = {
    findListing: host.findListing,
    shortIDs: host.shortIDs,
    clock: host.clock,
    words: host.words,
    newFence: host.newFence,
    read: host.read,
    ownerName: options.ownerName,
    buildSpecs: (listings) => buildToolSpecs(parts, listings),
    renderForm: (listing) => renderListingForm(parts, listing),
  };

  const opened = surfaces.map((surface) => ({
    surface: surface.open(surfaceHost),
    hidden: listOthersOperations(surfaces, surface),
  }));

  return {
    wordMessage: makeMessageWording(parts),
    forStep: (step, listOptions) => {
      const remembering = rememberOffered(step);

      const tools = joinTools(
        opened.map((one) =>
          one.surface.forStep(
            buildSurfaceStep(parts, hideOperations(remembering, one.hidden), listOptions),
            listOptions,
          ),
        ),
      );

      // Nothing outside the agent's own loop keeps a list as its transcript opened.
      return listOptions?.list === 'fixed' ? foldCatalogs(tools) : tools;
    },
  };
}

function collectTriggered(
  host: Pick<WordsHost, 'findListing'>,
  startsLoaded: StartsLoaded,
): readonly string[] {
  return startsLoaded === 'all'
    ? []
    : startsLoaded.filter((operation) => hasTriggerField(host.findListing(operation)?.input ?? {}));
}

function joinTools(joined: readonly ToolSurface[]): ToolSurface {
  const findOwner = (name: string) => joined.find((tools) => tools.has(name)) ?? null;

  // The first surface refuses a name that none has, in its own words.
  const useTool = (use: ToolUse): Promise<ToolOutcome> => {
    const owner = findOwner(use.name) ?? joined[0];

    return owner === undefined
      ? Promise.resolve(buildInvalidOutcome(`You have no tool named ${use.name}.`))
      : owner.use(use);
  };

  return {
    has: (name) => findOwner(name) !== null,
    readTools: async (asked) => {
      const lists = await Promise.all(
        joined.map(async (tools) => {
          const list = await tools.readTools(asked);

          // Of two tools under one name, the model gets the one that a use of the name reaches.
          const isOwn = (tool: Pick<ToolSpec, 'name'>) => findOwner(tool.name) === tools;

          return {
            loaded: list.loaded.filter((tool) => isOwn(tool)),
            carried: list.carried.filter((tool) => isOwn(tool)),
            groups: list.groups,
          };
        }),
      );

      return {
        loaded: lists.flatMap((list) => list.loaded),
        carried: lists.flatMap((list) => list.carried),
        groups: lists.flatMap((list) => list.groups),
      };
    },
    use: useTool,
    findOperationName: (name) => findOwner(name)?.findOperationName(name) ?? null,
  };
}

function buildSurfaceStep(
  parts: OfferingParts,
  step: ToolStep,
  options: ToolListOptions | undefined,
): SurfaceStep {
  const run = options?.list === 'fixed' ? runUncutUse : runToolUse;

  return {
    thread: step.thread,
    stopped: step.stopped,
    listOperations: async (wired) => {
      const offered = await step.capability.listOffered(wired);

      return offered.map((listing) => ({
        listing,
        startsLoaded: isStartingLoaded(parts.startsLoaded, listing),
      }));
    },
    readOffered: (wired) => readOffered(parts, step, wired),
    findListing: (name) => parts.tools.findTool(step.capability, name),
    readInstructions: (use, named) =>
      readInstructions(
        parts.options.gate,
        use,
        named.map((one) => ({
          ...one,
          toolName: parts.tools.findTool(step.capability, one.operation)?.toolName ?? one.name,
        })),
      ),
    runToolUse: (use, runOptions) => run(parts, step, use, runOptions),
  };
}

function foldCatalogs(tools: ToolSurface): ToolSurface {
  return {
    ...tools,
    readTools: async (asked) => {
      const list = await tools.readTools(asked);

      return { ...list, loaded: list.loaded.map((tool) => foldCatalog(tool)) };
    },
  };
}

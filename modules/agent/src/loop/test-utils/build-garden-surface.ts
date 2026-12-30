import type { ActionResult } from '@heynixie/kernel';
import type { Message, OverLimit } from '@heynixie/threads';
import { lateResult, text } from '@heynixie/threads';
import { z } from 'zod';
import type { OpenedSurfaces } from '../../surfaces/types.ts';
import type { ToolOutcome, ToolStep, ToolUse } from '../../types.ts';
import { toJsonObject } from '../turn/to-json-object.ts';
import type { ScriptedSurface } from './build-scripted-surface.ts';
import type { GardenHooks } from './types.ts';

interface GardenSurfaceParts {
  readonly hooks: GardenHooks;

  // The tools that answer from the script, by their names, beside the garden's own.
  readonly scripted: ScriptedSurface;
  readonly scriptedNames: readonly string[];
  readonly bedSuffix: string;
}

// The garden's tools and the words of its messages, with a hook at each point where a test may act.
export function buildGardenSurface(parts: GardenSurfaceParts): OpenedSurfaces {
  const hooks = parts.hooks;

  return {
    forStep: (step) => {
      const scriptedTools = parts.scripted.forStep(step);
      const useGarden = makeGardenUse(step, hooks, parts.bedSuffix);

      const useTool = (use: ToolUse) =>
        parts.scriptedNames.includes(use.name) ? scriptedTools.use(use) : useGarden(use);

      return {
        has: () => true,
        readTools: async (asked) => {
          const offered = await step.capability.listOffered(asked.wired);
          const scripted = await scriptedTools.readTools(asked);

          return {
            loaded: [
              ...offered.map((listing) => ({
                name: listing.toolName,
                description: listing.description,
                inputSchema: toJsonObject(listing.input),
              })),
              ...scripted.loaded,
            ],
            carried: scripted.carried,
            groups: scripted.groups,
          };
        },
        use: useTool,
        findOperationName: (name) => step.capability.findListing(name)?.operation ?? null,
      };
    },
    wordMessage: async (_wired, message, reader) => {
      await hooks.reading?.(reader);

      const words = wordValue(message, (operation) => reader.findListing(operation)?.description);

      return {
        messageID: message.id,
        atMs: message.atMs,
        from: pickAuthor(message, reader.threadID),
        ...(message.from.kind === 'actor' || message.from.kind === 'user'
          ? {}
          : { messageType: hooks.messageType ?? 'message' }),
        text: words,
        ...hooks.attached.get(words ?? ''),
        source: { type: 'threads.message', id: message.id },
        ...(message.from.kind === 'feature' ? { shownItems: hooks.shownItems ?? [] } : {}),
        ...(message.from.kind === 'feature' && hooks.changed !== undefined
          ? { changed: hooks.changed }
          : {}),
      };
    },
  };
}

const BED = z.object({ bed: z.string() });

function makeGardenUse(
  step: ToolStep,
  hooks: GardenHooks,
  bedSuffix: string,
): (use: ToolUse) => Promise<ToolOutcome> {
  return async (use) => {
    const listing = step.capability.findListing(use.name);

    if (listing === null) {
      return {
        kind: 'invalid',
        text: `You have no tool named ${use.name}.`,
        isError: true,
        sources: [],
      };
    }

    await hooks.asking?.();

    const input = listing.operation.startsWith('garden.')
      ? { bed: `${BED.parse(use.input).bed}${bedSuffix}` }
      : use.input;

    const result = await step.act(use.toolUseID, listing.operation, input);

    const outcome = toOutcome(result);

    await hooks.acted?.(outcome.actionID ?? 'none');

    return use.name === 'garden_dig' && hooks.quotes !== undefined
      ? { ...outcome, sources: hooks.quotes }
      : outcome;
  };
}

function toOutcome(result: ActionResult | OverLimit): ToolOutcome {
  return {
    kind: result.kind,
    text: wordResult(result),
    isError: result.kind !== 'done',
    sources: result.kind === 'done' ? (result.sources ?? []) : [],
    ...('actionID' in result ? { actionID: result.actionID } : {}),
  };
}

function wordResult(result: ActionResult | OverLimit): string {
  if (result.kind === 'done') {
    return typeof result.value === 'string'
      ? result.value
      : (JSON.stringify(result.value) ?? 'undefined');
  }

  return result.kind === 'failed' ? result.reason : `The action is ${result.kind}.`;
}

function wordValue(
  message: Message,
  findDescription: (operation: string) => string | undefined,
): string | null {
  if (message.value === null) {
    return null;
  }

  if (text.is(message)) {
    return message.value.text;
  }

  return lateResult.is(message)
    ? `Late: ${findDescription(message.value.operation) ?? 'gone'} ${wordResult(message.value.result)}`
    : `A message of type ${message.type}`;
}

function pickAuthor(message: Message, threadID: string) {
  if (message.from.kind === 'thread' && message.from.threadID === threadID) {
    return 'assistant';
  }

  return message.from.kind === 'feature' ? 'sender' : 'owner';
}

import type { GateDecision, ToolOutcome, ToolUse } from '@heynixie/agent';
import type { ActionResult, Listing, UntypedCapability } from '@heynixie/kernel';
import { resolveToolOutcome } from './resolve-tool-outcome.ts';
import { fillTriggerFields } from './schema/fill-trigger-fields.ts';
import { resolveToolInput } from './translate/resolve-tool-input.ts';
import type { ToolSurfaceOptions, TriggerListing } from './types.ts';

// Runs one tool use through the thread's capability: the instruction gate first, then the model's
// short IDs and times to exact values, the action, and back to short IDs and times in the zone.
export async function runToolUse(
  options: ToolSurfaceOptions,
  capability: UntypedCapability,
  use: ToolUse,
): Promise<ToolOutcome> {
  const found = capability.list().find((candidate) => candidate.toolName === use.name);

  if (found === undefined) {
    return {
      kind: 'invalid',
      text: `You have no tool named ${use.name}.`,
      isError: true,
      sources: [],
      isPrivate: false,
    };
  }

  const listing = fillListing(found, options.triggers?.(use.threadID) ?? []);

  const decision: GateDecision =
    options.gate === null
      ? { kind: 'run' }
      : await options.gate(
          {
            threadID: use.threadID,
            operation: listing.operation,
            name: use.name,
            seen: use.seen,
            seenMarks: use.seenMarks,
          },
          use.signal,
        );

  if (decision.kind === 'stop') {
    return {
      kind: 'gated',
      text: decision.text,
      isError: true,
      sources: decision.sources,
      isPrivate: false,
      ...(decision.marks.length === 0 ? {} : { marks: decision.marks }),
    };
  }

  const translated = await resolveToolInput(
    listing.input,
    use.input,
    options.shortIDs,
    options.zone(),
  );

  const result: ActionResult =
    translated.kind === 'invalid'
      ? translated
      : await capability.actByName(listing.operation, translated.value, { signal: use.signal });

  return resolveToolOutcome(listing, result, options, {
    threadID: use.threadID,
    sentInput: use.input,
  });
}

// The listing with each trigger field filled with what the thread may wait for now, so a time or an
// ID inside a match is translated both ways as any other is.
function fillListing(listing: Listing, triggers: readonly TriggerListing[]): Listing {
  return {
    ...listing,
    input: fillTriggerFields(listing.input, triggers),
    output: fillTriggerFields(listing.output, triggers),
    refusal: listing.refusal === null ? null : fillTriggerFields(listing.refusal, triggers),
  };
}

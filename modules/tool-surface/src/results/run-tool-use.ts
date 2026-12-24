import { actOnce } from '@heynixie/agent';
import type {
  GateDecision,
  ToolOutcome,
  ToolStep,
  ToolUse,
  TranslatedInput,
} from '@heynixie/agent';
import type { ActionResult, Listing } from '@heynixie/kernel';
import type { OverLimit } from '@heynixie/threads';
import { readShownZone } from '../read-shown-zone.ts';
import { renderUserEdits } from '../render/render-user-edits.ts';
import { fillListing } from '../schema/fill-listing.ts';
import type { SurfaceParts } from '../types.ts';
import { buildInvalidOutcome } from './build-invalid-outcome.ts';
import { resolveToolOutcome } from './resolve-tool-outcome.ts';

// Runs one tool use as the thread: the instruction gate first, then the model's short IDs and times to
// exact values, the action under the tool use's ID, and back to short IDs and times in the zone.
export async function runToolUse(
  parts: SurfaceParts,
  step: ToolStep,
  use: ToolUse,
): Promise<ToolOutcome> {
  const host = parts.host;
  const options = parts.options;
  const found = parts.tools.findTool(step.capability, use.name);

  if (found === null) {
    return buildInvalidOutcome(`You have no tool named ${use.name}.`);
  }

  const decision = await readDecision(parts, use, found);

  if (decision.kind === 'stop') {
    return {
      kind: 'gated',
      text: decision.text,
      isError: true,
      sources: decision.sources,
      isPrivate: false,
      ...(decision.shownItems.length === 0 ? {} : { shownItems: decision.shownItems }),
    };
  }

  const read = await host.read(async (wired) => {
    const triggers = await options.triggers?.(wired, step.thread.id);
    const zone = await readShownZone(host, wired, use.zone);

    const listing = fillListing(found, triggers ?? []);

    const translated = await host.words.resolveInput(listing.input, use.input, { zone, wired });

    return { zone, listing, translated };
  });

  const result = await runTranslated(step, use.toolUseID, {
    operation: read.listing.operation,
    translated: read.translated,
  });

  if (result.kind === 'over-limit') {
    return {
      kind: 'over-limit',
      text: `This run has used its ${formatCallCount(result.max)} to ${use.name}.`,
      isError: true,
      sources: [],
      isPrivate: false,
    };
  }

  const worded = await resolveToolOutcome(parts, {
    key: `${step.thread.id}/${use.toolUseID}`,
    listing: read.listing,
    result,
    sentInput: use.input,
    threadID: step.thread.id,
    zone: read.zone,
    read: host.read,
  });

  const outcome = worded.outcome;

  // A step that runs again can read the result of a call that the user changed since.
  const edits = renderUserEdits(result);

  return edits === null ? outcome : { ...outcome, text: `${outcome.text}\n${edits}` };
}

// The gate reads the tool's own name, because a model may also call a tool by its operation's.
function readDecision(parts: SurfaceParts, use: ToolUse, found: Listing): Promise<GateDecision> {
  const query = {
    threadID: use.threadID,
    operation: found.operation,
    name: found.toolName,
    seen: use.seen,
    seenItems: use.seenItems,
  };

  return parts.options.gate?.(query, use.signal) ?? Promise.resolve({ kind: 'run' });
}

interface TranslatedUse {
  readonly operation: string;
  readonly translated: TranslatedInput;
}

// Input that no longer reads, such as a time that the user's new zone skips, may be of an action that
// its key already began, which then gives its own result.
async function runTranslated(
  step: ToolStep,
  key: string,
  use: TranslatedUse,
): Promise<ActionResult | OverLimit> {
  if (use.translated.kind === 'translated') {
    return actOnce(step, key, use.operation, use.translated.value);
  }

  const began = await step.findAction(key, use.operation);

  return began ?? use.translated;
}

function formatCallCount(count: number): string {
  return count === 1 ? '1 call' : `${String(count)} calls`;
}

import type { ActionResult, Listing } from '@heynixie/kernel';
import type { OverLimit } from '@heynixie/threads';
import { toSettledResult } from '@zgeoff/std';
import { actOnce } from '../../act-once.ts';
import type { ToolOutcome, ToolStep, ToolUse } from '../../types.ts';
import { fillListing } from '../../words/schema/fill-listing.ts';
import { resolveUserEdits } from '../../words/translate/resolve-user-edits.ts';
import type { TranslatedInput } from '../../words/types.ts';
import { readShownZone } from '../read-shown-zone.ts';
import { renderUserEdits } from '../render/render-user-edits.ts';
import type { SurfaceParts, ToolRunOptions } from '../types.ts';
import { buildInvalidOutcome } from './build-invalid-outcome.ts';
import { readChangedForm } from './read-changed-form.ts';
import { readInstructions } from './read-instructions.ts';
import { resolveToolOutcome } from './resolve-tool-outcome.ts';

// Runs one tool use as the thread: the instruction gate first, then the model's short IDs and times to
// exact values, the action under the tool use's ID, and back to short IDs and times in the zone. Every
// surface acts through here.
export async function runToolUse(
  parts: SurfaceParts,
  step: ToolStep,
  use: ToolUse,
  runOptions: ToolRunOptions = {},
): Promise<ToolOutcome> {
  const found = parts.tools.findTool(step.capability, use.name);

  if (found === null) {
    return buildInvalidOutcome(`You have no tool named ${use.name}.`);
  }

  const refused = await readRefusal(parts, step, { use, found, check: runOptions.check });

  if (refused !== null) {
    return refused;
  }

  const outcome = await runFound(parts, step, { use, found, wordDone: runOptions.wordDone });

  return outcome.kind === 'invalid'
    ? addChangedForm(parts, step, { use, wordShown: runOptions.wordShown }, outcome)
    : outcome;
}

interface UseToCheck {
  readonly use: ToolUse;
  readonly found: Listing;
  readonly check: ToolRunOptions['check'];
}

// What keeps the action from beginning, or null when nothing does.
async function readRefusal(
  parts: SurfaceParts,
  step: ToolStep,
  asked: UseToCheck,
): Promise<ToolOutcome | null> {
  const use = asked.use;
  const findBegun = () => step.findAction(use.toolUseID, asked.found.operation);

  if (asked.check !== undefined && (await findBegun()) !== null) {
    return null;
  }

  // By the tool's own name, because a model may also call a tool by its operation's.
  const gated = await readInstructions(
    parts.options.gate,
    use,
    [
      {
        operation: asked.found.operation,
        name: asked.found.toolName,
        toolName: asked.found.toolName,
      },
    ],
    step.capability.actor.id,
  );

  if (asked.check !== undefined) {
    return gated ?? asked.check();
  }

  // The look costs a read, so a use with no check pays for it only once the gate stops it. An action
  // that began before a restart gives its result, because a model told that it did not run repeats it.
  return gated === null || (await findBegun()) !== null ? null : gated;
}

interface UseToRun {
  readonly use: ToolUse;
  readonly found: Listing;
  readonly wordDone: ToolRunOptions['wordDone'];
}

async function runFound(
  parts: SurfaceParts,
  step: ToolStep,
  running: UseToRun,
): Promise<ToolOutcome> {
  const use = running.use;
  const found = running.found;
  const wordDone = running.wordDone;
  const host = parts.host;
  const options = parts.options;

  const read = await host.read(async (wired) => {
    const triggers = await options.triggers?.(wired, step.thread.id);
    const zone = await readShownZone(host, wired, use.zone);

    const listing = fillListing(found, triggers ?? []);

    const translated = await host.words.resolveInput(listing.input, use.input, {
      zone,
      wired,
      actor: step.capability.actor,
    });

    return { zone, listing, translated };
  });

  const result = await runTranslated(step, use.toolUseID, {
    operation: read.listing.operation,
    translated: read.translated,
  });

  if (result.kind === 'over-limit') {
    return {
      kind: 'over-limit',
      text: `This run may make ${formatCallCount(result.max)} to ${use.name} and has made ${result.max === 1 ? 'it' : 'them all'}, so this one did not run.`,
      isError: true,
      sources: [],
    };
  }

  if (result.kind === 'done' && wordDone !== undefined) {
    return wordDone(result);
  }

  const outcome = await resolveToolOutcome(parts, {
    key: `${step.thread.id}/${use.toolUseID}`,
    listing: read.listing,
    result,
    sentInput: use.input,
    threadID: step.thread.id,
    zone: read.zone,
    read: host.read,
  });

  if (!('edits' in result) || result.edits === undefined) {
    return outcome;
  }

  // A step that runs again can read the result of a call that the user changed since.
  const changed = await host.read((wired) =>
    resolveUserEdits(host.words, read.listing.input, result, {
      threadID: null,
      zone: read.zone,
      wired,
    }),
  );

  const edits = renderUserEdits(changed, parts.options.ownerName);

  return edits === null ? outcome : { ...outcome, text: `${outcome.text}\n${edits}` };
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

interface RefusedUse {
  readonly use: ToolUse;
  readonly wordShown: ToolRunOptions['wordShown'];
}

// A refused input may follow a form that changed since the model loaded it, so the form of now goes with
// the refusal.
async function addChangedForm(
  parts: SurfaceParts,
  step: ToolStep,
  refused: RefusedUse,
  outcome: ToolOutcome,
): Promise<ToolOutcome> {
  const use = refused.use;
  const loaded = use.loaded?.find((tool) => tool.name === use.name);

  if (loaded === undefined) {
    return outcome;
  }

  // Nothing ran, and the refusal has its words, so a form that can't be read holds nothing up.
  const settled = await toSettledResult(readChangedForm(parts, step, loaded, refused.wordShown));

  const form = settled.status === 'fulfilled' ? settled.value : null;

  return form === null
    ? outcome
    : {
        ...outcome,
        text: `${outcome.text}\n\nThis tool has changed since it was loaded. Its form now:\n${form}`,
      };
}

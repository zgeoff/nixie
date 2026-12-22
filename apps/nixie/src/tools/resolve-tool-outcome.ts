import type { ToolOutcome } from '@heynixie/agent';
import type { ActionResult, Listing, ShortIDs } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { OUTSIDE_TEXT_MARK } from './constants.ts';
import { renderToolResult } from './render/render-tool-result.ts';
import { buildToolSchema } from './schema/build-tool-schema.ts';
import { collectSchemaNames } from './schema/collect-schema-names.ts';
import { isOutsideText } from './schema/is-outside-text.ts';
import { collectFieldSlots } from './translate/collect-field-slots.ts';
import { resolveShownFiles } from './translate/resolve-shown-files.ts';
import { resolveToolOutput } from './translate/resolve-tool-output.ts';
import type { ToolSurfaceOptions } from './types.ts';

// What the result is read for: the thread that reads it, which decides the files it shows, and the
// input the model sent, which a late notice has none of.
export interface OutcomeReader {
  readonly threadID: string | null;
  readonly sentInput?: unknown;
}

// An action result as the model reads it, with short IDs, times in the zone, and each file the
// thread may open by its name, type and size. A late notice of the same action reads the same way
// through this.
export async function resolveToolOutcome(
  listing: Listing,
  result: ActionResult,
  options: ToolSurfaceOptions,
  reader: OutcomeReader,
): Promise<ToolOutcome> {
  const outcome = {
    kind: result.kind,
    sources: pickSources(result),
    isPrivate: isPrivateResult(result),
    ...('actionID' in result ? { actionID: result.actionID } : {}),
  };

  try {
    const shown = await resolveShownOutcome(listing, result, options, reader);

    return { ...outcome, ...shown };
  } catch (error) {
    options.report?.({
      source: listing.operation,
      error: error instanceof Error ? error.name : typeof error,
    });

    return {
      ...outcome,
      text: pickUnshownText(result),
      isError: true,
    };
  }
}

// An output's words come from the action's sources. A refusal names no sources, so its words are
// untraced; every other result copies no subject's words.
function pickSources(result: ActionResult): ToolOutcome['sources'] {
  return match(result)
    .returnType<ToolOutcome['sources']>()
    .with(
      { kind: 'done' },
      { kind: 'sending' },
      { kind: 'sent' },
      (valued) => valued.sources ?? 'untraced',
    )
    .with({ kind: 'refused' }, () => 'untraced')
    .otherwise(() => []);
}

// Only a call that gave something back hides the rest of its turn from other readers. A refusal or a
// failure is marked for any input its operation could keep private.
function isPrivateResult(result: ActionResult): boolean {
  return match(result)
    .returnType<boolean>()
    .with(
      { kind: 'done' },
      { kind: 'sending' },
      { kind: 'sent' },
      (valued) => valued.isPrivate === true,
    )
    .otherwise(() => false);
}

async function resolveShownOutcome(
  listing: Listing,
  result: ActionResult,
  options: ToolSurfaceOptions,
  reader: OutcomeReader,
): Promise<Pick<ToolOutcome, 'text' | 'isError' | 'marks'>> {
  const zone = options.zone();

  const resolved = await resolveShownResult(listing, result, options.shortIDs, zone);

  // A refusal shows no file.
  const filesSchema = resolved.kind === 'done' ? listing.output : null;

  const files = await resolveShownFiles(filesSchema, pickShownValue(resolved), {
    threadID: reader.threadID,
    readFile: options.readFile ?? null,
    shortIDs: options.shortIDs,
  });

  const shown = resolved.kind === 'done' ? { ...resolved, value: files.value } : resolved;
  const shownSchema = shown.kind === 'refused' ? listing.refusal : listing.output;
  const isOutside = isOutsideText(shownSchema);

  const outsideSlots = isOutside
    ? []
    : [
        ...collectFieldSlots(shownSchema, pickShownValue(shown), OUTSIDE_TEXT_MARK, 'any-branch'),
        ...files.nameSlots,
      ];

  const rendered = renderToolResult(shown, {
    names: collectSchemaNames(listing.input),
    sentInput: reader.sentInput,
    inputSchema: buildToolSchema(listing.input, zone),
    fence: crypto.randomUUID().replaceAll('-', '').slice(0, 12),
    isOutside,
    outsideSlots,
  });

  const marks = collectMarks(listing.operation, result, options);

  return { ...rendered, ...(marks.length === 0 ? {} : { marks }) };
}

function resolveShownResult(
  listing: Listing,
  result: ActionResult,
  shortIDs: ShortIDs,
  zone: string,
): Promise<ActionResult> {
  return match(result)
    .returnType<Promise<ActionResult>>()
    .with({ kind: 'done' }, async (done) => ({
      ...done,
      value: await resolveToolOutput(listing.output, done.value, shortIDs, zone),
    }))
    .with({ kind: 'refused' }, async (refused) => ({
      ...refused,
      refusal: await resolveToolOutput(listing.refusal, refused.refusal, shortIDs, zone),
    }))
    .otherwise(() => Promise.resolve(result));
}

function pickShownValue(shown: ActionResult): unknown {
  return match(shown)
    .returnType<unknown>()
    .with({ kind: 'done' }, (done) => done.value)
    .with({ kind: 'refused' }, (refused) => refused.refusal)
    .otherwise(() => null);
}

function collectMarks(
  operation: string,
  result: ActionResult,
  options: ToolSurfaceOptions,
): readonly string[] {
  const collect = options.collectResultMarks;

  if (collect === null) {
    return [];
  }

  return match(result)
    .returnType<readonly string[]>()
    .with({ kind: 'done' }, (done) => collect(operation, done.value))
    .otherwise(() => []);
}

// Whether the call ran, so the model never repeats what it already did.
function pickUnshownText(result: ActionResult): string {
  return match(result)
    .returnType<string>()
    .with(
      { kind: 'done' },
      () =>
        'This call ran, but nixie could not show its result. Do not make it again only to see it.',
    )
    .with(
      { kind: 'refused' },
      () => 'This call was refused, so it did nothing. nixie could not show why.',
    )
    .otherwise(
      () =>
        'nixie could not show how this call ended, so part of it may have happened. Check before you make it again.',
    );
}

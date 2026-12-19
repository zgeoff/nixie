import type { ToolOutcome } from '@heynixie/agent';
import type { ActionResult, Listing, ShortIDs } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { OUTSIDE_TEXT_MARK } from './constants.ts';
import { renderToolResult } from './render/render-tool-result.ts';
import { buildToolSchema } from './schema/build-tool-schema.ts';
import { collectSchemaNames } from './schema/collect-schema-names.ts';
import { isOutsideText } from './schema/is-outside-text.ts';
import { collectFieldSlots } from './translate/collect-field-slots.ts';
import { resolveToolOutput } from './translate/resolve-tool-output.ts';
import type { ToolSurfaceOptions } from './types.ts';

// An action result as the model reads it, with short IDs and times in the zone. A late notice of
// the same action reads the same way through this, with no input the model sent.
export async function resolveToolOutcome(
  listing: Listing,
  result: ActionResult,
  options: ToolSurfaceOptions,
  sentInput?: unknown,
): Promise<ToolOutcome> {
  const zone = options.zone();

  const shown = await resolveShownResult(listing, result, options.shortIDs, zone);

  const shownSchema = shown.kind === 'refused' ? listing.refusal : listing.output;
  const isOutside = isOutsideText(shownSchema);

  const outsideSlots = isOutside
    ? []
    : collectFieldSlots(shownSchema, pickShownValue(shown), OUTSIDE_TEXT_MARK, 'any-branch');

  const rendered = renderToolResult(shown, {
    names: collectSchemaNames(listing.input),
    sentInput,
    inputSchema: buildToolSchema(listing.input, zone),
    fence: crypto.randomUUID().replaceAll('-', '').slice(0, 12),
    isOutside,
    outsideSlots,
  });

  const marks = collectMarks(listing.operation, result, options);

  return {
    ...rendered,
    kind: result.kind,
    sources: pickSources(result),
    isPrivate: isPrivateResult(result),
    ...(marks.length === 0 ? {} : { marks }),
    ...(result.kind === 'stopped' ? { hasBegun: result.hasBegun } : {}),
  };
}

function resolveShownResult(
  listing: Listing,
  result: ActionResult,
  shortIDs: ShortIDs,
  zone: string,
): Promise<ActionResult> {
  return match(result)
    .returnType<Promise<ActionResult>>()
    .with({ kind: 'done' }, { kind: 'sending' }, { kind: 'sent' }, async (valued) => ({
      ...valued,
      value: await resolveToolOutput(listing.output, valued.value, shortIDs, zone),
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
    .with({ kind: 'done' }, { kind: 'sending' }, { kind: 'sent' }, (valued) => valued.value)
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
    .with({ kind: 'done' }, { kind: 'sending' }, { kind: 'sent' }, (valued) =>
      collect(operation, valued.value),
    )
    .otherwise(() => []);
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

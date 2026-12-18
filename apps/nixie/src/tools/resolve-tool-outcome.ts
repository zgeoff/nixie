import type { ToolOutcome } from '@heynixie/agent';
import { FILE_SUBJECT_TYPE, collectFileFields } from '@heynixie/files';
import { BEGUN_CALL_REASON } from '@heynixie/kernel';
import type { ActionResult, Listing, ShortIDs } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { OUTSIDE_TEXT_MEANING } from './constants.ts';
import { renderToolResult } from './render/render-tool-result.ts';
import { collectSchemaNames } from './schema/collect-schema-names.ts';
import { isOutsideText } from './schema/is-outside-text.ts';
import { buildReplacedValue } from './translate/build-replaced-value.ts';
import type { Replacement } from './translate/build-replaced-value.ts';
import { collectMeaningSlots } from './translate/collect-meaning-slots.ts';
import { resolveToolOutput } from './translate/resolve-tool-output.ts';
import type { MeaningSlot, ToolSurfaceOptions } from './types.ts';

// An action result as the model reads it, with short IDs and times in the zone. A late notice of
// the same action reads the same way through this.
export async function resolveToolOutcome(
  listing: Listing,
  result: ActionResult,
  options: ToolSurfaceOptions,

  // The thread that reads it, which its files are opened for.
  threadID: string | null = null,
): Promise<ToolOutcome> {
  const translated = await resolveShownResult(listing, result, options.shortIDs, options.zone());

  // With no thread to open them for, files keep their bare IDs.
  const files = threadID === null ? null : (options.files ?? null);

  const shownFiles = await resolveShownFiles(
    { listing, result, translated },
    files,
    options.shortIDs,
    threadID ?? '',
  );

  const shown = shownFiles.shown;
  const pictures = shownFiles.pictures;
  const shownSchema = shown.kind === 'refused' ? listing.refusal : listing.output;
  const isOutside = isOutsideText(shownSchema);

  const outsideSlots = isOutside
    ? []
    : [
        ...collectMeaningSlots(
          shownSchema,
          pickShownValue(shown),
          OUTSIDE_TEXT_MEANING,
          'any-branch',
        ),
        ...shownFiles.names,
      ];

  const rendered = renderToolResult(shown, {
    names: collectSchemaNames(listing.input),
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
    ...('actionID' in result ? { actionID: result.actionID } : {}),
    ...(marks.length === 0 ? {} : { marks }),
    ...(pictures.length === 0 ? {} : { pictures }),
    ...(result.kind === 'stopped' ? { hasBegun: result.hasBegun } : {}),
    ...(result.kind === 'failed' && result.reason === BEGUN_CALL_REASON ? { isCut: true } : {}),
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

interface Resolved {
  readonly listing: Listing;
  readonly result: ActionResult;
  readonly translated: ActionResult;
}

interface ShownFiles {
  readonly shown: ActionResult;
  readonly pictures: readonly string[];

  // Whoever sent a file named it, so each name is text from outside nixie.
  readonly names: readonly MeaningSlot[];
}

// Each file of a done result reads as its ID, name, type and size. Only a picture its operation marks
// goes to the model as a picture, and only when the thread may open it.
async function resolveShownFiles(
  resolved: Resolved,
  files: NonNullable<ToolSurfaceOptions['files']> | null,
  shortIDs: ShortIDs,
  threadID: string,
): Promise<ShownFiles> {
  const result = resolved.result;
  const translated = resolved.translated;

  if (result.kind !== 'done' || translated.kind !== 'done' || files === null) {
    return { shown: translated, pictures: [], names: [] };
  }

  const replacements: Replacement[] = [];
  const pictures: string[] = [];
  const names: MeaningSlot[] = [];

  for (const found of collectFileFields(resolved.listing.output, result.value)) {
    const info = await files.readInfo(threadID, found.fileID);

    const shortID = await shortIDs.readShortID({
      type: FILE_SUBJECT_TYPE,
      id: found.fileID,
    });

    const file = shortID ?? found.fileID;

    replacements.push({
      path: found.path,
      value:
        info === null
          ? { file }
          : { file, name: info.name, mediaType: info.mediaType, bytes: info.bytes },
    });

    if (info !== null) {
      names.push({ path: [...found.path, 'name'], value: info.name, subjectTypes: [] });
    }

    if (found.isShown && info?.mediaType.startsWith('image/') === true) {
      pictures.push(found.fileID);
    }
  }

  return {
    shown: { ...translated, value: buildReplacedValue(translated.value, replacements) },
    pictures,
    names,
  };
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

import type { ActionResult, Listing, WiredRead } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ToolOutcome } from '../../types.ts';
import { renderOutsideText } from '../../words/render/render-outside-text.ts';
import type { ShownOutput } from '../../words/types.ts';
import { renderToolResult } from '../render/render-tool-result.ts';
import { collectFileRefs } from '../schema/collect-file-refs.ts';
import { collectSchemaNames } from '../schema/collect-schema-names.ts';
import { isOutsideText } from '../schema/is-outside-text.ts';
import type { SurfaceParts, WordsHost } from '../types.ts';
import { wordOrRefuse } from '../word-or-refuse.ts';

export interface OutcomeAsk {
  // The same for each try of one result.
  readonly key: string;
  readonly listing: Listing;
  readonly result: ActionResult;

  // The input the model sent, which a late result has none of.
  readonly sentInput?: unknown;

  // The thread that reads it, which decides the files it shows.
  readonly threadID: string;
  readonly zone: string;

  // The transaction to read in: one of its own, or the caller's.
  readonly read: WordsHost['read'];

  // Left out, a read that fails is tried 3 times.
  readonly maxTries?: number;
}

// An action result as the model reads it, with short IDs, times in the zone, and each file the
// thread may open by its name, type and size. A late result reads the same way through this.
export function resolveToolOutcome(parts: SurfaceParts, ask: OutcomeAsk): Promise<ToolOutcome> {
  const result = ask.result;

  const outcome = {
    kind: result.kind,
    sources: pickSources(result),
    isPrivate: isPrivateResult(result),
    ...(result.kind === 'done' && result.changed !== undefined
      ? { changed: { operation: ask.listing.operation, text: result.changed } }
      : {}),
    ...('actionID' in result ? { actionID: result.actionID } : {}),
  };

  // How the model names the action, once a read has found it.
  const held: { actionShortID: string | null } = { actionShortID: null };

  return parts.faults.wordOrHold<ToolOutcome>({
    key: ask.key,
    source: ask.listing.operation,
    ...(ask.maxTries === undefined ? {} : { maxTries: ask.maxTries }),
    word: async () => {
      const shown = await ask.read(async (wired) => {
        held.actionShortID = await readActionShortID(parts, result, wired);

        return resolveShownOutcome(parts, ask, wired);
      });

      return { ...outcome, ...shown };
    },
    buildUnshown: () => ({
      ...outcome,
      text: renderUnshownText(result, held.actionShortID),
      isError: true,
    }),
  });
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

function readActionShortID(
  parts: SurfaceParts,
  result: ActionResult,
  wired: WiredRead,
): Promise<string | null> {
  return 'actionID' in result
    ? parts.host.shortIDs.readShortID({ type: 'kernel.action', id: result.actionID }, wired)
    : Promise.resolve(null);
}

const MAX_RESULT_PICTURES = 4;

async function resolveShownOutcome(
  parts: SurfaceParts,
  ask: OutcomeAsk,
  wired: WiredRead,
): Promise<Pick<ToolOutcome, 'text' | 'isError' | 'shownItems' | 'pictures'>> {
  const listing = ask.listing;
  const result = ask.result;
  const words = parts.host.words;
  const place = { zone: ask.zone, wired };

  // A refusal shows no file.
  const shown = await match(result)
    .returnType<Promise<ShownOutput | null>>()
    .with({ kind: 'done' }, (done) =>
      words.resolveOutput(listing.output, done.value, { ...place, threadID: ask.threadID }),
    )
    .with({ kind: 'refused' }, (refused) =>
      words.resolveOutput(listing.refusal, refused.refusal, { ...place, threadID: null }),
    )
    .otherwise(() => Promise.resolve(null));

  return wordOrRefuse(() => {
    const schema = result.kind === 'refused' ? listing.refusal : listing.output;
    const isOutside = isOutsideText(schema);
    const fence = parts.host.newFence();
    const inputSchema = words.buildSchema(listing.input);

    const named =
      result.kind === 'invalid'
        ? { ...result, issues: words.buildIssues(listing.input, result.issues) }
        : result;

    const rendered = renderToolResult(named, {
      toolName: listing.toolName,
      value: shown?.value,
      names: collectSchemaNames(inputSchema),
      sentInput: ask.sentInput,
      inputSchema,
      fence,
      isOutside,
      outside: isOutside ? [] : (shown?.outside ?? []),
      ownerName: parts.options.ownerName,
      wordRuling: parts.options.wordRuling ?? (() => null),
    });

    const shownItems =
      result.kind === 'done'
        ? (parts.options.listShownItems?.(listing.operation, result.value) ?? [])
        : [];

    // It names fields of the schema, which a server wrote.
    const text =
      result.kind === 'invalid' && listing.isFromOutside
        ? `The input doesn't fit this tool from outside nixie:\n${renderOutsideText(rendered.text, fence)}`
        : rendered.text;

    const shownPictures =
      result.kind === 'done' ? collectFileRefs(listing.output, result.value).pictures : [];

    const pictures = shownPictures.slice(0, MAX_RESULT_PICTURES);
    const leftOut = shownPictures.length - pictures.length;

    return {
      ...rendered,
      ...(leftOut === 0
        ? { text }
        : {
            text: `${text}\nYou see the first ${String(MAX_RESULT_PICTURES)} pictures of this result. nixie left out ${String(leftOut)} more.`,
          }),
      ...(shownItems.length === 0 ? {} : { shownItems }),
      ...(pictures.length === 0 ? {} : { pictures }),
    };
  });
}

function renderUnshownText(result: ActionResult, actionShortID: string | null): string {
  const text = pickUnshownText(result);

  return actionShortID === null ? text : `${text} Its action is \`${actionShortID}\`.`;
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

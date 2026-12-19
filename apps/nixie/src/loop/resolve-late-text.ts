import { field } from '@heynixie/kernel';
import type { Edit, LateNotice, Listing } from '@heynixie/kernel';
import { z } from 'zod';
import { resolveToolOutcome } from '../tools/resolve-tool-outcome.ts';
import { renderZonedTime } from '../tools/time/render-zoned-time.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';

export interface LateTextOptions {
  readonly surface: ToolSurfaceOptions;

  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;
}

export type LateWords = Pick<LateNotice, 'operation' | 'result' | 'edits' | 'later'>;

export type LateText =
  | { readonly kind: 'text'; readonly text: string; readonly pictures: readonly string[] }
  | { readonly kind: 'wait'; readonly reason: string };

export interface LateReader {
  // The operation that ran, or null once nothing installed has it.
  readonly operation: Listing | null;

  // The thread that reads the result, which its files are opened for.
  readonly threadID: string;
}

// What a thread reads when an action it made settles after the thread moved on.
export async function resolveLateText(
  options: LateTextOptions,
  notice: LateWords,

  heard: LateReader,
): Promise<LateText> {
  const picked = pickLateNoticeText(notice, {
    ownerName: options.ownerName,
    formatTime: (atMs) => renderZonedTime(atMs, options.surface.zone()),
  });

  if (picked.kind === 'wait') {
    return picked;
  }

  const settled =
    picked.kind === 'text'
      ? { text: picked.text, pictures: [] }
      : await resolveLateResult(options, notice, heard);

  return { kind: 'text', ...settled, text: `${settled.text}${formatEdits(notice.edits)}` };
}

interface SettledText {
  readonly text: string;

  // The pictures the result shows, by file ID.
  readonly pictures: readonly string[];
}

// A send that ends after its call returned reads as the regular tools word its result, named by its
// operation. A thread's messages reach the owner's view, so a private result is left out.
async function resolveLateResult(
  options: LateTextOptions,
  notice: LateWords,
  heard: LateReader,
): Promise<SettledText> {
  const operation = heard.operation ?? buildGoneListing(notice.operation);
  const call = `Your call to ${notice.operation} settled`;

  const outcome = await resolveToolOutcome(
    operation,
    notice.result,
    options.surface,
    heard.threadID,
  );

  return outcome.isPrivate
    ? { text: `${call}. Its result is private, so this message leaves it out.`, pictures: [] }
    : { text: `${call}:\n${outcome.text}`, pictures: outcome.pictures ?? [] };
}

// Nothing says any more what the result of a gone operation holds, so all of it reads as outside text.
function buildGoneListing(operation: string): Listing {
  const outside = z.toJSONSchema(field.outsideText());

  return {
    operation,
    toolName: operation,
    description: '',
    input: {},
    output: outside,
    refusal: outside,
    effects: [],
    keepsResult: true,
  };
}

// The words that ran in place of the assistant's own, as v1 gave them back beside a sent mail.
function formatEdits(edits: readonly Edit[] | undefined): string {
  return edits === undefined
    ? ''
    : `\nThe owner changed it before approving: ${JSON.stringify(
        Object.fromEntries(edits.map((edit) => [edit.path.join('.'), edit.value])),
      )}`;
}

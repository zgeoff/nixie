import type { Edit, LateNotice, Listing } from '@heynixie/kernel';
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
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'wait'; readonly reason: string };

// What a thread reads when an action it made settles after the thread moved on.
export async function resolveLateText(
  options: LateTextOptions,
  notice: LateWords,

  // The operation that ran, or null once nothing installed has it.
  operation: Listing | null,
): Promise<LateText> {
  const picked = pickLateNoticeText(notice, {
    ownerName: options.ownerName,
    formatTime: (atMs) => renderZonedTime(atMs, options.surface.zone()),
  });

  if (picked.kind === 'wait') {
    return picked;
  }

  const settled =
    picked.kind === 'text' ? picked.text : await resolveLateResult(options, notice, operation);

  return { kind: 'text', text: `${settled}${formatEdits(notice.edits)}` };
}

// A send that ends after its call returned reads as the regular tools word its result, named by its
// operation. A thread's messages reach the owner's view, so a private result is left out.
async function resolveLateResult(
  options: LateTextOptions,
  notice: LateWords,
  operation: Listing | null,
): Promise<string> {
  const call = `Your call to ${notice.operation} settled`;

  if (operation === null) {
    return `${call}. This nixie no longer has that operation, so its result can't be shown.`;
  }

  const outcome = await resolveToolOutcome(operation, notice.result, options.surface);

  return outcome.isPrivate
    ? `${call}. Its result is private, so this message leaves it out.`
    : `${call}:\n${outcome.text}`;
}

// The words that ran in place of the assistant's own, as v1 gave them back beside a sent mail.
function formatEdits(edits: readonly Edit[] | undefined): string {
  return edits === undefined
    ? ''
    : `\nThe owner changed it before approving: ${JSON.stringify(
        Object.fromEntries(edits.map((edit) => [edit.path.join('.'), edit.value])),
      )}`;
}

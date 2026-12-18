import { field } from '@heynixie/kernel';
import type { Edit, LateNotice, Listing, UntypedCapability, WiredRead } from '@heynixie/kernel';
import { z } from 'zod';
import { resolveToolOutcome } from '../tools/resolve-tool-outcome.ts';
import { renderZonedTime } from '../tools/time/render-zoned-time.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';

export interface LateTextOptions {
  // The capabilities that between them reach every operation whose late result a thread can hear,
  // such as the conversation's and a task's own.
  readonly capabilities: readonly Pick<UntypedCapability, 'list'>[];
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
  tx?: WiredRead,
): Promise<LateText> {
  const picked = pickLateNoticeText(notice, {
    ownerName: options.ownerName,
    formatTime: (atMs) => renderZonedTime(atMs, options.surface.zone()),
  });

  if (picked.kind === 'wait') {
    return picked;
  }

  const settled =
    picked.kind === 'text' ? picked.text : await resolveLateResult(options, notice, tx);

  return { kind: 'text', text: `${settled}${formatEdits(notice.edits)}` };
}

// A send that ends after its call returned reads as the regular tools word its result, named by its
// operation. The outbox runs inside the kernel's write, so short IDs are read through its handle. A
// thread's messages reach the owner's view, so a private result is left out.
async function resolveLateResult(
  options: LateTextOptions,
  notice: LateWords,
  tx: WiredRead | undefined,
): Promise<string> {
  const listing = options.capabilities
    .flatMap((capability) => capability.list())
    .find((candidate) => candidate.operation === notice.operation);

  const shortIDs = options.surface.shortIDs;

  const outcome = await resolveToolOutcome(
    listing ?? buildGoneListing(notice.operation),
    notice.result,
    {
      ...options.surface,
      shortIDs: {
        readShortID: (subject) => shortIDs.readShortID(subject, tx),
        resolve: (shortID) => shortIDs.resolve(shortID, tx),
      },
    },
  );

  const call = `Your call to ${notice.operation} settled`;

  return outcome.isPrivate
    ? `${call}. Its result is private, so this message leaves it out.`
    : `${call}:\n${outcome.text}`;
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

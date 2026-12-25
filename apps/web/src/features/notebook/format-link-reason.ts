import type { ReadNote } from './types.ts';

type NoteLink = NonNullable<ReadNote['links']>[number];

// What a link's row says of its reason, or null for a link without one.
export function formatLinkReason(
  link: Pick<NoteLink, 'reason' | 'isReasonDamaged' | 'isReasonHidden'>,
): string | null {
  if (link.isReasonDamaged === true) {
    return "its reason can't be read";
  }

  return link.isReasonHidden === true ? 'turn on “Show private” to read its reason' : link.reason;
}

import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinksTable, NoteRow, Reader } from '../types.ts';
import type { LinkReason } from './read-link-reasons.ts';

// Nothing left says whether a forgotten note was private, so the reason of a link to one waits for
// the user to show private notes. The link itself still shows.
export function hideGoneNoteReason(
  reader: Reader,
  rows: ReadonlyMap<string, NoteRow>,
  link: Pick<LinksTable, 'to_type' | 'to_id'>,
  reason: LinkReason | undefined,
): LinkReason {
  const isGoneNote = link.to_type === NOTE_SUBJECT_TYPE && !rows.has(link.to_id);

  if (reason === undefined || !isGoneNote || reader.showsPrivate) {
    return reason ?? { reason: null };
  }

  return { reason: null, isReasonHidden: true };
}

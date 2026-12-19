import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { MAX_REASON_LENGTH } from '../../constants.ts';
import type { LinkNotesInput } from '../note-id-input.ts';

const TARGET_ISSUE = "set to to { kind: 'note', noteID } or { kind: 'event', eventID }";

// A link's target names exactly one note or one event; the tool's schema can't say which field
// goes with which kind, so this check does.
export function collectLinkIssues(input: LinkNotesInput): InvalidInput[] {
  const issues: InvalidInput[] = [];
  const to = input.to;
  const isNote = to.kind === 'note' && to.eventID === undefined && (to.noteID ?? '').trim() !== '';

  const isEvent =
    to.kind === 'event' && to.noteID === undefined && (to.eventID ?? '').trim() !== '';

  if (!isNote && !isEvent) {
    issues.push(invalid('to', TARGET_ISSUE));
  }

  if (
    input.reason !== undefined &&
    (input.reason.trim() === '' || input.reason.length > MAX_REASON_LENGTH)
  ) {
    issues.push(
      invalid('reason', `set reason to 1 to ${MAX_REASON_LENGTH} characters, or leave it out`),
    );
  }

  return issues;
}

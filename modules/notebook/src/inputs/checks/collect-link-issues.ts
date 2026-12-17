import type { Issue } from '@heynixie/kernel';
import { MAX_REASON_LENGTH } from '../../constants.ts';
import type { LinkNotesInput } from '../note-id-input.ts';

const TARGET_ISSUE = "set to to { kind: 'note', noteID } or { kind: 'event', eventID }";

// A link's target names exactly one note or one event; the tool's schema can't say which field
// goes with which kind, so this check does.
export function collectLinkIssues(input: LinkNotesInput): Issue[] {
  const issues: Issue[] = [];
  const to = input.to;
  const isNote = to.kind === 'note' && to.eventID === undefined && (to.noteID ?? '').trim() !== '';

  const isEvent =
    to.kind === 'event' && to.noteID === undefined && (to.eventID ?? '').trim() !== '';

  if (!isNote && !isEvent) {
    issues.push({ path: ['to'], message: TARGET_ISSUE });
  }

  if (
    input.reason !== undefined &&
    (input.reason.trim() === '' || input.reason.length > MAX_REASON_LENGTH)
  ) {
    issues.push({
      path: ['reason'],
      message: `set reason to 1 to ${MAX_REASON_LENGTH} characters, or leave it out`,
    });
  }

  return issues;
}

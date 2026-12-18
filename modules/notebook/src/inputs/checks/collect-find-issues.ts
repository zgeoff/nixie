import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { MAX_FIND_TEXT_LENGTH } from '../../constants.ts';
import type { FindNotesInput } from '../note-id-input.ts';

export function collectFindIssues(input: FindNotesInput): InvalidInput[] {
  if (input.text === undefined && input.tag === undefined) {
    return [invalid([], 'set text, tag or both to say what to find')];
  }

  const issues: InvalidInput[] = [];

  if (
    input.text !== undefined &&
    (input.text.trim() === '' || input.text.length > MAX_FIND_TEXT_LENGTH)
  ) {
    issues.push(invalid('text', `set text to 1 to ${MAX_FIND_TEXT_LENGTH} characters to look for`));
  }

  if (input.tag !== undefined && input.tag.trim() === '') {
    issues.push(invalid('tag', 'set tag to one tag to look for'));
  }

  return issues;
}

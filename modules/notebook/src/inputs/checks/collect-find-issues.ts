import type { Issue } from '@heynixie/kernel';
import { MAX_FIND_TEXT_LENGTH } from '../../constants.ts';
import type { FindNotesInput } from '../note-id-input.ts';

export function collectFindIssues(input: FindNotesInput): Issue[] {
  if (input.text === undefined && input.tag === undefined) {
    return [{ path: [], message: 'set text, tag or both to say what to find' }];
  }

  const issues: Issue[] = [];

  if (
    input.text !== undefined &&
    (input.text.trim() === '' || input.text.length > MAX_FIND_TEXT_LENGTH)
  ) {
    issues.push({
      path: ['text'],
      message: `set text to 1 to ${MAX_FIND_TEXT_LENGTH} characters to look for`,
    });
  }

  if (input.tag !== undefined && input.tag.trim() === '') {
    issues.push({ path: ['tag'], message: 'set tag to one tag to look for' });
  }

  return issues;
}

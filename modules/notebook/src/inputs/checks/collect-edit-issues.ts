import type { Issue } from '@heynixie/kernel';
import type { EditNoteInput } from '../note-id-input.ts';
import { collectContentIssues } from './collect-content-issues.ts';

export function collectEditIssues(input: EditNoteInput): Issue[] {
  const changes = [input.title, input.body, input.tags, input.isPrivate].filter(
    (field) => field !== undefined,
  );

  if (changes.length === 0) {
    return [{ path: [], message: 'set at least one of title, body, tags and isPrivate to change' }];
  }

  return collectContentIssues(input);
}

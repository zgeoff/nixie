import type { TaskChangeRow } from '../../types.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';

interface NoticeWords {
  readonly name: string | null;
  readonly isUnreadable: boolean;

  // What starts the task since the change, or null for nothing.
  readonly when: DefinitionWords['when'];
}

// What a line about a change says of the task. A change whose words are damaged still gets its line,
// so nothing that was changed goes unseen.
export function pickNoticeWords(
  kind: TaskChangeRow['kind'],
  words: DefinitionWords | null,
): NoticeWords {
  return {
    name: words?.name ?? null,
    isUnreadable: words === null,
    when: kind === 'removed' ? null : (words?.when ?? null),
  };
}

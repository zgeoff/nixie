import type { ReactNode } from 'react';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { collectFileChanges } from './collect-file-changes.ts';
import { SkillFilesList } from './skill-files-list.tsx';
import type { SkillFile } from './types.ts';

interface FileChangesProps {
  readonly label: string;
  readonly before: readonly SkillFile[];
  readonly after: readonly SkillFile[];
}

// The changed words of each file that differs.
export function FileChanges(props: FileChangesProps): ReactNode {
  const changes = collectFileChanges(props.before, props.after);

  return changes.length === 0 ? (
    <p>No words differ.</p>
  ) : (
    <SkillFilesList
      files={changes.map((change) => ({
        path: change.path,
        text: <WordDiff after={change.after} before={change.before} />,
      }))}
      label={props.label}
    />
  );
}

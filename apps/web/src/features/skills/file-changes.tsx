import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { collectFileChanges } from './collect-file-changes.ts';
import type { SkillFile } from './types.ts';

export interface FileChangesProps {
  readonly label: string;
  readonly before: readonly SkillFile[];
  readonly after: readonly SkillFile[];
}

const files = css({ display: 'flex', flexDirection: 'column', gap: '2' });
const fileText = css({ color: 'text', fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap' });

// The changed words of each file that differs.
export function FileChanges(props: FileChangesProps): ReactNode {
  const changes = collectFileChanges(props.before, props.after);

  return changes.length === 0 ? (
    <p>No words differ.</p>
  ) : (
    <ul aria-label={props.label} className={files}>
      {changes.map((change) => (
        <li aria-label={change.path} key={change.path}>
          <p>{change.path}</p>
          <p className={fileText}>
            <WordDiff after={change.after} before={change.before} />
          </p>
        </li>
      ))}
    </ul>
  );
}

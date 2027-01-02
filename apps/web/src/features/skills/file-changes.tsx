import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { collectFileChanges } from './collect-file-changes.ts';
import type { SkillFile } from './types.ts';

export interface FileChangesProps {
  readonly label: string;
  readonly before: readonly SkillFile[];
  readonly after: readonly SkillFile[];
}

const files = css({ display: 'flex', flexDirection: 'column', gap: '2' });

const fileText = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'panelField',
  padding: '3',
  fontFamily: 'mono',
  fontSize: 'sm',
  lineHeight: '1.6',
  maxHeight: '45dvh',
  overflowY: 'auto',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
});

// The changed words of each file that differs.
export function FileChanges(props: FileChangesProps): ReactNode {
  const changes = collectFileChanges(props.before, props.after);

  return changes.length === 0 ? (
    <p>No words differ.</p>
  ) : (
    <ul aria-label={props.label} className={files}>
      {changes.map((change) => (
        <li aria-label={change.path} key={change.path}>
          <strong>{change.path}</strong>
          <p className={fileText}>
            <WordDiff after={change.after} before={change.before} />
          </p>
        </li>
      ))}
    </ul>
  );
}

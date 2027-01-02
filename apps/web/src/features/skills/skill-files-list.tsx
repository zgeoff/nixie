import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { SkillFile } from './types.ts';

export interface SkillFilesListProps {
  readonly label: string;
  readonly files: readonly SkillFile[];
}

const fileText = css({
  fontFamily: 'mono',
  fontSize: 'sm',
  lineHeight: '1.65',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  padding: { base: '3', md: '4' },
  maxHeight: '60dvh',
  maxWidth: 'full',
  overflowY: 'auto',
  backgroundColor: 'surface',
  borderRadius: 'panel',
});

// Every file of a skill, to read.
export function SkillFilesList(props: SkillFilesListProps): ReactNode {
  return (
    <ul aria-label={props.label} className={pageStyles.list}>
      {props.files.map((file) => (
        <li className={pageStyles.row} aria-label={file.path} key={file.path}>
          <h3 className={css({ textStyle: 'panelTitle' })}>{file.path}</h3>
          <pre className={fileText}>{file.text}</pre>
        </li>
      ))}
    </ul>
  );
}

import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { SkillFile } from './types.ts';

export interface SkillFilesListProps {
  readonly label: string;
  readonly files: readonly SkillFile[];
}

const fileText = css({ fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap' });

// Every file of a skill, to read.
export function SkillFilesList(props: SkillFilesListProps): ReactNode {
  return (
    <ul aria-label={props.label} className={pageStyles.list}>
      {props.files.map((file) => (
        <li aria-label={file.path} key={file.path}>
          <p>{file.path}</p>
          <pre className={fileText}>{file.text}</pre>
        </li>
      ))}
    </ul>
  );
}

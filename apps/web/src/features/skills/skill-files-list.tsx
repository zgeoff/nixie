import { CodeBlock, List, Row } from '@heynixie/design-system';
import type { ReactNode } from 'react';

interface SkillFilesListProps {
  readonly label: string;
  readonly files: readonly { readonly path: string; readonly text: ReactNode }[];
}

// Every file of a skill, to read.
export function SkillFilesList(props: SkillFilesListProps): ReactNode {
  return (
    <List aria-label={props.label} density="compact">
      {props.files.map((file) => (
        <Row aria-label={file.path} key={file.path} title={file.path} titleLevel={3}>
          <CodeBlock label={`Text of ${file.path}`}>{file.text}</CodeBlock>
        </Row>
      ))}
    </List>
  );
}

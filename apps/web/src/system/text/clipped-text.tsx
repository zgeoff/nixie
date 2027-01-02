import { CodeBlock, TextAction } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { SourceCode } from './source-code.tsx';

export interface ClippedTextProps {
  // names the text to a screen reader
  readonly label: string;
  readonly text: string;
  readonly language?: 'json' | undefined;
}

const clipLength = 600;

// A text of a tool or an action, which shows its start alone until you ask for the rest.
export function ClippedText(props: ClippedTextProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const isLong = props.text.length > clipLength;
  const text = isLong && !isOpen ? `${props.text.slice(0, clipLength)}…` : props.text;

  return (
    <>
      {isLong ? (
        <div>
          <TextAction
            aria-expanded={isOpen}
            onClick={() => {
              setOpen(!isOpen);
            }}
            size="note"
          >
            {isOpen ? 'Show less' : `Show all ${props.text.length.toLocaleString('en')} characters`}
          </TextAction>
        </div>
      ) : null}
      <CodeBlock label={props.label}>
        {props.language === undefined ? text : <SourceCode language={props.language} text={text} />}
      </CodeBlock>
    </>
  );
}

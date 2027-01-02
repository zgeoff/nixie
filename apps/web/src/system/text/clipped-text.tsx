import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { SourceCode } from './source-code.tsx';

export interface ClippedTextProps {
  readonly text: string;
  readonly language?: 'json' | undefined;
}

const clipLength = 600;
const toggle = css({ cursor: 'pointer', display: 'block', textDecoration: 'underline' });

const value = css({
  backgroundColor: 'surface',
  borderRadius: 'md',
  fontFamily: 'mono',
  fontSize: 'xs',
  maxHeight: '96',
  overflow: 'auto',
  overflowWrap: 'anywhere',
  padding: '2',
  whiteSpace: 'pre-wrap',
});

// A text of a tool or an action, which shows its start alone until you ask for the rest.
export function ClippedText(props: ClippedTextProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const isLong = props.text.length > clipLength;
  const text = isLong && !isOpen ? `${props.text.slice(0, clipLength)}…` : props.text;

  return (
    <>
      {isLong ? (
        <button
          className={toggle}
          onClick={() => {
            setOpen(!isOpen);
          }}
          type="button"
        >
          {isOpen ? 'Show less' : `Show all ${props.text.length.toLocaleString('en')} characters`}
        </button>
      ) : null}
      <pre className={value}>
        {props.language === undefined ? text : <SourceCode language={props.language} text={text} />}
      </pre>
    </>
  );
}

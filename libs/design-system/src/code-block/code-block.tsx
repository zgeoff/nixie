import type { ReactNode } from 'react';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { css, cx } from '../styled-system/css';

const blockStyles = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'block',
  color: 'text',
  fontFamily: 'mono',
  fontSize: 'sm',
  lineHeight: '1.5',
  maxHeight: '24rem',
  minWidth: '0',
  overflow: 'auto',
  overflowWrap: 'anywhere',
  overscrollBehavior: 'contain',
  padding: '3',
  scrollbarWidth: 'thin',
  whiteSpace: 'pre-wrap',
});

interface CodeBlockProps {
  readonly label: string;
  readonly children: ReactNode;
}

// Code or recorded text, kept as it was written. It takes the focus, so the arrow keys scroll it.
export function CodeBlock(props: CodeBlockProps): ReactNode {
  return (
    <pre
      aria-label={props.label}
      className={cx(blockStyles, focusRingStyles)}
      role="region"
      tabIndex={0}
    >
      {props.children}
    </pre>
  );
}

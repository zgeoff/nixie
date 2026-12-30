import type { ReactNode } from 'react';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { textBox } from './text-box.ts';

export interface TextDifferenceProps {
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

// One text with the words that went struck through and the words that came underlined.
export function TextDifference(props: TextDifferenceProps): ReactNode {
  return (
    <pre aria-label={props.label} className={textBox}>
      <WordDiff after={props.after} before={props.before} />
    </pre>
  );
}

import type { ReactNode } from 'react';
import { errorWordsStyles } from '../field/error-words-styles.ts';

interface ErrorNoteProps {
  readonly children: ReactNode;
}

// What went wrong with a press, announced as it appears. A field says its own with its error.
export function ErrorNote(props: ErrorNoteProps): ReactNode {
  return (
    <p className={errorWordsStyles} role="alert">
      {props.children}
    </p>
  );
}

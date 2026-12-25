import type { ReactNode } from 'react';
import { useState } from 'react';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NoteForgetConfirmation } from './note-forget-confirmation.tsx';
import type { ReadNote } from './types.ts';

export interface NoteForgetControlProps {
  readonly noteID: string;

  // null for a note whose title the page doesn't show
  readonly note: ReadNote | null;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

export function NoteForgetControl(props: NoteForgetControlProps): ReactNode {
  // what the page showed when you pressed the button, which the question names
  const [asked, setAsked] = useState<{ readonly note: ReadNote | null } | null>(null);
  const isCatchingUp = useCatchingUp('notebook.read');

  if (asked === null) {
    return (
      <button
        className={pageStyles.button}
        disabled={isCatchingUp}
        onClick={() => {
          setAsked({ note: props.note });
        }}
        type="button"
      >
        Forget this note
      </button>
    );
  }

  return (
    <NoteForgetConfirmation
      asked={asked.note}
      newestVersion={props.note?.newestVersion ?? null}
      noteID={props.noteID}
      onClosed={() => {
        setAsked(null);
      }}
      onForgotten={props.onForgotten}
    />
  );
}

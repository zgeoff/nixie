import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { NoteForgetConfirmation } from './note-forget-confirmation.tsx';
import type { ReadNote } from './types.ts';

export interface NoteForgetControlProps {
  readonly noteID: string;

  // null for a note whose title the page doesn't show
  readonly note: ReadNote | null;
  readonly onForgotten: () => void;
}

export function NoteForgetControl(props: NoteForgetControlProps): ReactNode {
  // what the page showed when you pressed the button, which the question names
  const [asked, setAsked] = useState<{ readonly note: ReadNote | null } | null>(null);
  const isCatchingUp = useCatchingUp('notebook.read');

  return (
    <>
      <ActionMenu
        label="Note actions"
        items={[
          {
            label: 'Forget this note',
            disabled: isCatchingUp,
            onSelect: () => {
              setAsked({ note: props.note });
            },
          },
        ]}
      />
      {asked === null ? null : (
        <NoteForgetConfirmation
          asked={asked.note}
          newestVersion={props.note?.newestVersion ?? null}
          noteID={props.noteID}
          onClosed={() => {
            setAsked(null);
          }}
          onForgotten={props.onForgotten}
        />
      )}
    </>
  );
}

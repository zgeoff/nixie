import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { NoteBody } from './note-body.tsx';
import type { ReadNote } from './types.ts';

export interface NoteTextProps {
  readonly note: ReadNote;
  readonly text: string;
}

// The text of a note that isn't private. The page asks for the checked items once you tick them.
export function NoteText(props: NoteTextProps): ReactNode {
  const nixie = useNixieClient();
  const [isShown, setShown] = useState(false);
  const note = props.note;

  const whole = useQuery({
    ...buildOperationQuery(nixie, 'notebook.read', {
      noteID: note.noteID,
      version: note.version,
      part: 'all',
      includeChecked: true,
    }),
    enabled: isShown,
  });

  const withChecked = whole.data?.kind === 'note' ? whole.data.body : null;

  return (
    <>
      <NoteBody
        checked={note.checkedCount === 0 ? null : { isShown, onChange: setShown }}
        text={isShown ? (withChecked ?? props.text) : props.text}
      />
      {isShown && whole.isError ? (
        <p role="alert">The checked items did not load. {describeRequestError(whole.error)}</p>
      ) : null}
    </>
  );
}

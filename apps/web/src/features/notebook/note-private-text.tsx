import type { OutputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { NoteBody } from './note-body.tsx';
import type { ReadNote } from './types.ts';

export type OpenedNote = OutputOf<'notebook.open-private'>;

export interface NotePrivateTextProps {
  readonly note: ReadNote;

  // null until you press Open
  readonly opened: OpenedNote | null;
  readonly onOpened: (opened: OpenedNote) => void;
}

const fold = css({
  alignItems: 'baseline',
  borderColor: 'border',
  borderStyle: 'dashed',
  borderWidth: '1px',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '3',
  padding: '3',
});

const diff = css({ fontSize: 'sm', whiteSpace: 'pre-wrap' });

// The text of a private note, which waits for your press. nixie notes when you open one, so a press
// tried again after a lost answer is the same press.
export function NotePrivateText(props: NotePrivateTextProps): ReactNode {
  const note = props.note;
  const onOpened = props.onOpened;
  const press = usePress('notebook.open-private', `${note.noteID}/${String(note.version)}`);
  const [isShown, setShown] = useState(false);

  const open = useMutation({
    mutationFn: () => runForValue(press, { noteID: note.noteID, version: note.version }),
    onSuccess: onOpened,

    // the text leaves the browser with the page
    gcTime: 0,
  });

  if (props.opened === null) {
    return (
      <div className={fold}>
        <p>nixie marked this note private, so its text stays closed until you open it.</p>
        <button
          className={pageStyles.button}
          disabled={open.isPending}
          onClick={() => {
            open.mutate();
          }}
          type="button"
        >
          Open
        </button>
        <PressWait press={press} />
        {open.isError ? (
          <p role="alert">{describePressError('The note did not open.', open.error)}</p>
        ) : null}
      </div>
    );
  }

  const opened = props.opened;
  const text = isShown ? opened.body : (opened.openItems ?? opened.body);

  return (
    <>
      <NoteBody
        checked={note.checkedCount === 0 ? null : { isShown, onChange: setShown }}
        text={text}
      />
      {opened.previousBody === null || opened.previousBody === opened.body ? null : (
        <section aria-label="Changes since the version before">
          <h2 className={pageStyles.subheading}>Changes since the version before</h2>
          <p className={diff}>
            <WordDiff after={opened.body} before={opened.previousBody} />
          </p>
        </section>
      )}
    </>
  );
}

import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { NoteBody } from './note-body.tsx';
import type { ReadNote } from './types.ts';

export interface NoteTextProps {
  readonly note: ReadNote;
}

const diff = css({ fontSize: 'sm', whiteSpace: 'pre-wrap' });

export function NoteText(props: NoteTextProps): ReactNode {
  const [isShown, setShown] = useState(false);
  const note = props.note;
  const showChanges = note.isPrivate && note.version > 1;

  const whole = useVisitRead({
    operation: 'notebook.read',
    input: {
      noteID: note.noteID,
      version: note.version,
      part: 'all',
      includeChecked: true,
      ...(note.isPrivate ? { showPrivate: true } : {}),
    },
    isEnabled: note.checkedCount > 0 && (isShown || showChanges),
  });

  const withChecked = whole.data?.kind === 'note' ? whole.data.body : null;

  const previous = useVisitRead({
    operation: 'notebook.read',
    input: {
      noteID: note.noteID,
      version: Math.max(1, note.version - 1),
      part: 'all',
      includeChecked: true,
      showPrivate: true,
    },
    isEnabled: showChanges,
  });

  const before = previous.data?.kind === 'note' ? previous.data.body : null;
  const after = note.checkedCount > 0 ? withChecked : note.body;

  return (
    <>
      <NoteBody
        checked={note.checkedCount === 0 ? null : { isShown, onChange: setShown }}
        text={isShown ? (withChecked ?? note.body) : note.body}
      />
      {isShown && whole.isError ? (
        <p role="alert">The checked items did not load. {describeRequestError(whole.error)}</p>
      ) : null}
      {before === null || after === null || before === after ? null : (
        <section aria-label="Changes since the version before">
          <h2 className={pageStyles.subheading}>Changes since the version before</h2>
          <p className={diff}>
            <WordDiff after={after} before={before} />
          </p>
        </section>
      )}
    </>
  );
}

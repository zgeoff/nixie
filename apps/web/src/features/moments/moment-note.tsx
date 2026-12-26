import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { MomentNoteForm } from './moment-note-form.tsx';
import type { MomentPartProps } from './types.ts';

// Your own words about the moment, apart from what a model wrote.
export function MomentNote(props: MomentPartProps): ReactNode {
  const note = props.moment.note;
  const [isWriting, setWriting] = useState(false);

  const stopWriting = (): void => {
    setWriting(false);
  };

  return (
    <section aria-label="Your note" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Your note</h2>
      {note === null ? null : (
        <div>
          <p className={css({ whiteSpace: 'pre-wrap' })}>{note.text}</p>
          <p className={pageStyles.muted}>
            Written <ShownTime atMs={note.atMs} />
          </p>
        </div>
      )}
      {isWriting ? (
        <MomentNoteForm
          cancelLabel="Cancel"
          moment={props.moment}
          onCancel={stopWriting}
          onSaved={stopWriting}
        />
      ) : (
        <button
          className={pageStyles.button}
          onClick={() => {
            setWriting(true);
          }}
          type="button"
        >
          {note === null ? 'Add a note' : 'Edit the note'}
        </button>
      )}
    </section>
  );
}

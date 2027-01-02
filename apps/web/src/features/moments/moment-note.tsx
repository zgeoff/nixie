import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Your note</h2>
        {isWriting ? null : (
          <Pressable
            kind="plain"
            size="small"
            label={note === null ? 'Add a note' : 'Edit the note'}
            onClick={() => {
              setWriting(true);
            }}
          />
        )}
      </div>
      {note === null ? null : (
        <div
          className={css({
            backgroundColor: 'bg.kept',
            borderRadius: 'panel',
            padding: '16px',
            display: 'grid',
            gap: '8px',
          })}
        >
          <p className={css({ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' })}>{note.text}</p>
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
      ) : null}
    </section>
  );
}

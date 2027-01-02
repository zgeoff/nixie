import { Note, Pressable, Section } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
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
    <Section
      actions={
        <Pressable
          kind="plain"
          size="small"
          label={note === null ? 'Add a note' : 'Edit the note'}
          onClick={() => {
            setWriting(true);
          }}
        />
      }
      size="group"
      title="Your note"
    >
      {note === null ? null : (
        <>
          <p className={css({ whiteSpace: 'pre-wrap' })}>{note.text}</p>
          <Note>
            Written <ShownTime atMs={note.atMs} />
          </Note>
        </>
      )}
      {isWriting ? (
        <MomentNoteForm moment={props.moment} onClose={stopWriting} onSaved={stopWriting} />
      ) : null}
    </Section>
  );
}

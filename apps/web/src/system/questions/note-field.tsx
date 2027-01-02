import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

export interface NoteFieldProps {
  readonly note: string;
  readonly onNote: (note: string) => void;
}

const box = css({
  display: 'flex',
  flexBasis: 'full',
  minWidth: '0',
  flexDirection: 'column',
  textStyle: 'menuGroup',
  gap: '1.5',
  '& > textarea': {
    width: 'full',
    minHeight: '20',
    fontWeight: 'normal',
    fontFamily: 'words',
    resize: 'vertical',
  },
});

// What you say with a reject or a later.
export function NoteField(props: NoteFieldProps): ReactNode {
  return (
    <label className={box}>
      Note (optional)
      <textarea
        placeholder="Tell nixie why or what to change"
        maxLength={500}
        onChange={(event) => {
          props.onNote(event.target.value);
        }}
        value={props.note}
      />
    </label>
  );
}

import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

export interface NoteFieldProps {
  readonly note: string;
  readonly onNote: (note: string) => void;
}

const box = css({ display: 'flex', flexBasis: '100%', flexDirection: 'column', gap: '1' });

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

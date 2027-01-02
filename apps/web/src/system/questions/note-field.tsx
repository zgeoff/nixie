import { TextArea } from '@heynixie/design-system';
import type { ReactNode } from 'react';

export interface NoteFieldProps {
  readonly note: string;
  readonly onNote: (note: string) => void;
}

// What you say with a reject or a later.
export function NoteField(props: NoteFieldProps): ReactNode {
  return (
    <TextArea
      label="Note (optional)"
      maxLength={500}
      onChange={(event) => {
        props.onNote(event.target.value);
      }}
      placeholder="Tell nixie why or what to change"
      value={props.note}
    />
  );
}

import type { ReactNode } from 'react';

export interface SavedNoteProps {
  // null before any change on this page
  readonly version: number | null;
}

export function SavedNote(props: SavedNoteProps): ReactNode {
  return props.version === null ? null : (
    <p role="status">Saved as version {props.version}. It holds from the next turn on.</p>
  );
}

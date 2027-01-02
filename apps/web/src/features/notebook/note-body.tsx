import { Empty, Inline, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { NoteImage } from './note-image.tsx';

export interface NoteBodyProps {
  readonly text: string;

  // the switch for the checked items of a checklist, or null when none is checked
  readonly checked: {
    readonly isShown: boolean;
    readonly onChange: (isShown: boolean) => void;
  } | null;
}

// The assistant wrote it, so it renders as a reply does: no raw HTML, safe links only, and a picture
// that nixie doesn't store as a link, so opening a note never calls out to another site.
export function NoteBody(props: NoteBodyProps): ReactNode {
  const checked = props.checked;

  return (
    <>
      {checked === null ? null : (
        <Inline>
          <TickRow isTicked={checked.isShown} label="Show checked" onTick={checked.onChange} />
        </Inline>
      )}
      {props.text === '' && checked !== null ? (
        <Empty>All items are checked.</Empty>
      ) : (
        <ReplyText
          renderStoredImage={(file, alt) => <NoteImage alt={alt} file={file} />}
          text={props.text}
        />
      )}
    </>
  );
}

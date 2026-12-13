import { useState } from 'react';
import type { ReactNode } from 'react';
import { NoteStoredImage } from './note-stored-image';
import { ReplyText } from './reply-text';

export interface NoteBodyProps {
  readonly text: string;
  readonly openItems?: string | undefined;
}

// A body renders as a reply does: no raw HTML, safe links only, and an image that is not a stored
// one renders as a link, so opening a note never calls out to a fetched page's image host.
export function NoteBody(props: NoteBodyProps): ReactNode {
  const [showChecked, setShowChecked] = useState(false);
  const body = showChecked ? props.text : (props.openItems ?? props.text);

  return (
    <>
      {props.openItems === undefined ? null : (
        <label>
          <input
            type="checkbox"
            checked={showChecked}
            onChange={(event) => {
              setShowChecked(event.currentTarget.checked);
            }}
          />{' '}
          Show checked
        </label>
      )}
      {body === '' && props.openItems !== undefined ? (
        <p>All items checked.</p>
      ) : (
        <ReplyText
          renderStoredImage={(image, alt) => <NoteStoredImage alt={alt} image={image} />}
          text={body}
        />
      )}
    </>
  );
}

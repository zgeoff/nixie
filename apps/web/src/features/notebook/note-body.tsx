import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
        <label className={pageStyles.check}>
          <input
            checked={checked.isShown}
            onChange={(event) => {
              checked.onChange(event.target.checked);
            }}
            type="checkbox"
          />
          Show checked
        </label>
      )}
      {props.text === '' && checked !== null ? (
        <p>All items are checked.</p>
      ) : (
        <ReplyText
          renderStoredImage={(file, alt) => <NoteImage alt={alt} file={file} />}
          text={props.text}
        />
      )}
    </>
  );
}

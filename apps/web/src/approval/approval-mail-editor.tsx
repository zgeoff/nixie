import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import type { MailDraft } from './types';

export interface ApprovalMailEditorProps {
  readonly draft: MailDraft;

  // false for a reply, whose subject comes from its thread
  readonly hasSubject: boolean;

  // true when the mail has an HTML version that the edit of the text drops
  readonly isDroppingHTML: boolean;
  readonly onDraft: (draft: MailDraft) => void;
}

const field = css({ display: 'flex', flexDirection: 'column', fontSize: 'sm', gap: '1' });
const meta = css({ fontSize: 'sm', opacity: '0.8' });

// The subject and the text of a mail, which the user can change before approving it. nixie sends
// the mail as it stands here.
export function ApprovalMailEditor(props: ApprovalMailEditorProps): ReactNode {
  const draft = props.draft;

  return (
    <>
      {props.hasSubject ? (
        <label className={field}>
          Subject
          <input
            maxLength={989}
            onChange={(event) => {
              props.onDraft({ ...draft, subject: event.target.value });
            }}
            type="text"
            value={draft.subject}
          />
        </label>
      ) : null}
      <label className={field}>
        Text
        <textarea
          onChange={(event) => {
            props.onDraft({ ...draft, text: event.target.value });
          }}
          rows={8}
          value={draft.text}
        />
      </label>
      {props.isDroppingHTML ? (
        <p className={meta} role="status">
          The HTML version of this mail is dropped, and nixie sends your text alone.
        </p>
      ) : null}
    </>
  );
}

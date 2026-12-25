import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { MAIL_SUBJECT_TYPE } from './constants.ts';
import { describeMailState } from './describe-mail-state.ts';
import type { ListedMail } from './types.ts';

export interface MailRowProps {
  readonly mail: ListedMail;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

// One mail by its people and its subject. Its text stays with the assistant, which opens it.
export function MailRow(props: MailRowProps): ReactNode {
  const mail = props.mail;
  const subject = describeSubject(mail);
  const state = describeMailState(mail.state);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('mail.list');
  const [isForgetting, setForgetting] = useState(false);

  return (
    <li aria-label={`Mail: ${subject}`} className={pageStyles.row}>
      <span className={pageStyles.muted}>
        {describePeople(mail)} · <ShownTime atMs={mail.atMs} />
      </span>
      <span>{subject}</span>
      {state === null ? null : <span className={pageStyles.muted}>{state}</span>}
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this mail"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={(mayLeaveQuotes) => {
            props.onForgotten(mayLeaveQuotes);
            void queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.list') });
          }}
          question="Forget this mail for good? nixie erases its people, its words and its files. Your mail service keeps its own copy."
          shownBy="mail.list"
          subject={{ type: MAIL_SUBJECT_TYPE, id: mail.mailID }}
        />
      ) : (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            disabled={isCatchingUp}
            onClick={() => {
              setForgetting(true);
            }}
            type="button"
          >
            Forget
          </button>
        </div>
      )}
    </li>
  );
}

function describeSubject(mail: ListedMail): string {
  if (mail.subject === null) {
    return "The record of this mail is damaged, so nixie can't show it.";
  }

  return mail.subject === '' ? 'No subject' : mail.subject;
}

function describePeople(mail: ListedMail): string {
  if (mail.from === null) {
    return "A person nixie can't read";
  }

  return mail.to === undefined ? mail.from : `To ${mail.to.join(', ')}`;
}

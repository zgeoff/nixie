import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { MAIL_SUBJECT_TYPE } from './constants.ts';
import { describeMailState } from './describe-mail-state.ts';
import type { ListedMail } from './types.ts';

export interface MailRowProps {
  readonly mail: ListedMail;
  readonly isForgetting: boolean;
  readonly isDisabled: boolean;
  readonly onForgetChange: (id: string | null) => void;
  readonly onForgotten: () => void;
}

// One mail by its people and its subject. Its text stays with the assistant, which opens it.
export function MailRow(props: MailRowProps): ReactNode {
  const mail = props.mail;
  const subject = describeSubject(mail);
  const state = describeMailState(mail.state);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('mail.list');

  return (
    <li aria-label={`Mail: ${subject}`} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <span className={pageStyles.muted}>{describePeople(mail)}</span>
        <span className={pageStyles.muted}>
          <ShownTime atMs={mail.atMs} />
        </span>
      </div>
      <span className={css({ textStyle: 'panelTitle' })}>{subject}</span>
      <div className={pageStyles.rowHeader}>
        {mail.state === undefined && mail.isUnread ? (
          <span
            className={css({
              textStyle: 'noteStrong',
              borderRadius: 'round',
              backgroundColor: 'bright.sky',
              color: 'text.onBright',
              paddingInline: '2',
              paddingBlock: '1',
            })}
          >
            Unread
          </span>
        ) : null}
        {state === null ? null : (
          <span
            className={css({
              textStyle: 'noteStrong',
              borderInlineStartWidth: '4px',
              borderColor: 'bright.pink',
              paddingInlineStart: '2',
            })}
          >
            {state}
          </span>
        )}
        {props.isForgetting ? null : (
          <div className={css({ marginInlineStart: 'auto' })}>
            <TextAction
              size="quiet"
              disabled={isCatchingUp || props.isDisabled}
              onClick={() => {
                props.onForgetChange(mail.mailID);
              }}
              type="button"
            >
              Forget
            </TextAction>
          </div>
        )}
      </div>
      {props.isForgetting ? (
        <ForgetConfirmation
          label="Forget this mail"
          onClosed={() => {
            props.onForgetChange(null);
          }}
          onForgotten={() => {
            props.onForgotten();
            void queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.list') });
          }}
          question="Forget this mail for good? nixie erases its people, its words and its private attachments. Saved files stay. Your mail service keeps its own copy."
          shownBy="mail.list"
          subject={{ type: MAIL_SUBJECT_TYPE, id: mail.mailID }}
        />
      ) : null}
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

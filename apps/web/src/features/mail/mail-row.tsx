import { ActionMenu, Badge, Row } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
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
  const isCatchingUp = useCatchingUp('mail.list');

  return (
    <Row
      aria-label={`Mail: ${subject}`}
      end={
        <>
          <ActionMenu
            label={`Actions for ${subject}`}
            items={[
              {
                label: 'Forget',
                disabled: isCatchingUp || props.isDisabled,
                onSelect: () => {
                  props.onForgetChange(mail.mailID);
                },
              },
            ]}
          />
          {props.isForgetting ? (
            <ForgetConfirmation
              label="Forget this mail"
              onClosed={() => {
                props.onForgetChange(null);
              }}
              onForgotten={props.onForgotten}
              question={`This erases “${subject}”, its addresses and its private attachments. Saved files and the copy at your mail service stay.`}
              shownBy="mail.list"
              subject={{ type: MAIL_SUBJECT_TYPE, id: mail.mailID }}
            />
          ) : null}
        </>
      }
      facts={
        <>
          {describePeople(mail)} · <ShownTime atMs={mail.atMs} />
        </>
      }
      mark={
        <>
          {mail.state === undefined && mail.isUnread ? <Badge tone="plain">Unread</Badge> : null}
          {state === null ? null : (
            <Badge tone={mail.state === 'failed' || mail.state === 'unsure' ? 'yellow' : 'plain'}>
              {state}
            </Badge>
          )}
        </>
      }
      title={subject}
    />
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

import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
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
  const isCatchingUp = useCatchingUp('mail.list');

  return (
    <li
      aria-label={`Mail: ${subject}`}
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr) auto',
        alignItems: 'center',
        gap: '2',
        borderBottomWidth: '1px',
        borderColor: 'border.hairline',
        paddingBlock: '3',
        overflowWrap: 'anywhere',
      })}
    >
      <div
        className={css({
          display: 'grid',
          gap: '1',
          minWidth: '0',
          gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0,1fr) auto' },
          columnGap: '4',
          alignItems: 'center',
        })}
      >
        <div className={pageStyles.rowHeader}>
          <span
            className={css({ textStyle: 'listTitle', _phone: { textStyle: 'listTitlePhone' } })}
          >
            {subject}
          </span>
        </div>
        <div
          className={css({
            display: 'flex',
            gap: '2',
            alignItems: 'center',
            flexWrap: 'wrap',
            gridRow: { base: '3', md: '1 / 3' },
            gridColumn: { md: '2' },
            textStyle: 'note',
            color: 'text.muted',
            justifyContent: { md: 'end' },
          })}
        >
          {mail.state === undefined && mail.isUnread ? (
            <span
              className={css({
                backgroundColor: 'bright.sky',
                borderRadius: 'round',
                paddingInline: '2',
                color: 'text.onBright',
                textStyle: 'noteStrong',
              })}
            >
              Unread
            </span>
          ) : null}
          {state === null ? null : (
            <strong
              className={css({
                backgroundColor: 'bg.slip',
                color: 'text',
                textStyle: 'noteStrong',
                borderRadius: 'round',
                paddingInline: '2',
                '&[data-attention]': { backgroundColor: 'bright.yellow', color: 'text.onBright' },
              })}
              data-attention={mail.state === 'failed' || mail.state === 'unsure' || undefined}
            >
              {state}
            </strong>
          )}
          <ShownTime atMs={mail.atMs} />
        </div>
        <span className={pageStyles.muted}>{describePeople(mail)}</span>
      </div>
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

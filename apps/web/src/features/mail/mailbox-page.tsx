import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectForm } from './connect-form.tsx';
import { ConnectedMailbox } from './connected-mailbox.tsx';
import { MailList } from './mail-list.tsx';
import type { MailBox, Mailbox } from './types.ts';

const BOXES = [
  { box: 'received', label: 'Received' },
  { box: 'sent', label: 'Sent' },
] as const;

// The assistant's own mailbox, and the mail that arrived there or went from it.
export function MailboxPage(): ReactNode {
  const [box, setBox] = useState<MailBox>('received');

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Mailbox</h1>
        <Link className={pageStyles.link} to="/mailbox-settings">
          Mailbox settings
        </Link>
      </div>
      <MailboxConnection isSetup={false} />
      <div aria-label="Which mail to show" className={pageStyles.actions} role="group">
        {BOXES.map((one) => (
          <Pressable
            aria-pressed={box === one.box}
            kind={box === one.box ? 'sky' : 'plain'}
            size="small"
            label={one.label}
            key={one.box}
            onClick={() => {
              setBox(one.box);
            }}
          />
        ))}
      </div>
      <MailList box={box} key={box} />
    </main>
  );
}

export function MailboxSettingsPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Mailbox settings</h1>
        <Link className={pageStyles.link} to="/mailbox">
          Mailbox
        </Link>
      </div>
      <MailboxConnection isSetup />
    </main>
  );
}

interface MailboxConnectionProps {
  readonly isSetup: boolean;
}

function MailboxConnection(props: MailboxConnectionProps): ReactNode {
  const nixie = useNixieClient();
  const mailbox = useQuery(buildOperationQuery(nixie, 'mail.read-mailbox', {}));

  return (
    <>
      {mailbox.isPending ? <p className={pageStyles.muted}>Loading the mailbox…</p> : null}
      {mailbox.isError ? (
        <p role="alert">
          The mailbox did not load. {describeRequestError(mailbox.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void mailbox.refetch();
            }}
            type="button"
          >
            Load the mailbox again
          </button>
        </p>
      ) : null}
      {mailbox.data === undefined ? null : (
        <MailboxPart mailbox={mailbox.data} isSetup={props.isSetup} />
      )}
    </>
  );
}

interface MailboxPartProps extends MailboxConnectionProps {
  readonly mailbox: Mailbox | null;
}

function MailboxPart(props: MailboxPartProps): ReactNode {
  if (!props.isSetup) {
    return props.mailbox === null ? (
      <p className={pageStyles.muted}>
        No mailbox connected. Open Mailbox settings to connect one.
      </p>
    ) : (
      <p className={pageStyles.muted}>The assistant's mailbox is {props.mailbox.address}.</p>
    );
  }

  return props.mailbox === null ? <ConnectForm /> : <ConnectedMailbox mailbox={props.mailbox} />;
}

import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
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
  const nixie = useNixieClient();
  const [box, setBox] = useState<MailBox>('received');

  const mailbox = useQuery({
    queryKey: buildOperationKey('mail.read-mailbox'),
    queryFn: () => runRead(nixie, 'mail.read-mailbox', {}),
  });

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Mailbox</h1>
      <p className={pageStyles.muted}>
        The assistant sends and reads mail with an address of its own. A mail to somebody you don't
        know asks you first.
      </p>
      {mailbox.isPending ? <p className={pageStyles.muted}>Loading the mailbox…</p> : null}
      {mailbox.isError ? (
        <p role="alert">
          The mailbox did not load. {describeCallError(mailbox.error)}{' '}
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
      {mailbox.isSuccess ? <MailboxPart mailbox={mailbox.data} /> : null}
      <div aria-label="Which mail to show" className={pageStyles.actions} role="group">
        {BOXES.map((one) => (
          <button
            aria-pressed={box === one.box}
            className={pageStyles.button}
            key={one.box}
            onClick={() => {
              setBox(one.box);
            }}
            type="button"
          >
            {one.label}
          </button>
        ))}
      </div>
      <MailList box={box} key={box} />
    </main>
  );
}

interface MailboxPartProps {
  readonly mailbox: Mailbox | null;
}

function MailboxPart(props: MailboxPartProps): ReactNode {
  return props.mailbox === null ? <ConnectForm /> : <ConnectedMailbox mailbox={props.mailbox} />;
}

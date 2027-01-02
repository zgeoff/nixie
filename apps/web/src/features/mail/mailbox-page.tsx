import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectForm } from './connect-form.tsx';
import { ConnectedMailbox } from './connected-mailbox.tsx';
import { MailList } from './mail-list.tsx';
import type { Mailbox } from './types.ts';

// The assistant's own mailbox, and the mail that arrived there or went from it.
export function MailboxPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Mailbox</h1>
        <Link className={pageStyles.sectionLink} to="/mailbox-settings">
          Mailbox settings
        </Link>
      </div>
      <MailboxConnection isSetup={false} />
      <MailList />
    </main>
  );
}

export function MailboxSettingsPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Mailbox settings</h1>
        <BackLink to="/mailbox" label="Mailbox" />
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

  // Keep an unfinished setup form on a failed refresh. A disconnect needs a current address.
  const keepDraft = props.isSetup && mailbox.data === null;
  const current = mailbox.isError && !keepDraft ? undefined : mailbox.data;

  return (
    <>
      {mailbox.isPending ? <p className={pageStyles.muted}>Loading the mailbox…</p> : null}
      {mailbox.isError ? (
        <div className={pageStyles.stack}>
          <p role="alert">The mailbox did not load. {describeRequestError(mailbox.error)}</p>
          <div>
            <Pressable
              kind="plain"
              size="small"
              label="Load the mailbox again"
              disabled={mailbox.isFetching}
              onClick={() => {
                void mailbox.refetch();
              }}
            />
          </div>
        </div>
      ) : null}
      {current === undefined ? null : (
        <MailboxPart
          mailbox={current}
          isSetup={props.isSetup}
          isStale={mailbox.isFetching || mailbox.isError}
        />
      )}
    </>
  );
}

interface MailboxPartProps extends MailboxConnectionProps {
  readonly isStale: boolean;
  readonly mailbox: Mailbox | null;
}

function MailboxPart(props: MailboxPartProps): ReactNode {
  const isCatchingUp = useCatchingUp('mail.read-mailbox');
  const isDisabled = props.isStale || isCatchingUp;

  if (!props.isSetup) {
    return props.mailbox === null ? (
      <div>
        <p>No mailbox connected. Open Mailbox settings to connect one.</p>
        <p className={pageStyles.muted}>
          You can still find mail nixie kept from earlier connections.
        </p>
      </div>
    ) : (
      <div>
        <strong className={pageStyles.subheading}>{props.mailbox.address}</strong>
        <p className={pageStyles.muted}>
          Search includes past connections. Ask nixie to read a message.
        </p>
      </div>
    );
  }

  return (
    <SlippedCard variant="panel">
      <div className={css({ padding: { base: '4', md: '6' } })}>
        {props.mailbox === null ? (
          <ConnectForm isDisabled={isDisabled} />
        ) : (
          <ConnectedMailbox
            key={JSON.stringify([
              props.mailbox.mailboxID,
              props.mailbox.connectedAtMs,
              props.mailbox.tokenFingerprint,
            ])}
            mailbox={props.mailbox}
            isDisabled={isDisabled}
          />
        )}
      </div>
    </SlippedCard>
  );
}

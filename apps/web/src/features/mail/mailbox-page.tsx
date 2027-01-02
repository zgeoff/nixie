import { Empty, Loading, Page, PageHeader } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectForm } from './connect-form.tsx';
import { ConnectedMailbox } from './connected-mailbox.tsx';
import { MailList } from './mail-list.tsx';

// The assistant's own mailbox, and the mail that arrived there or went from it.
export function MailboxPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'mail.read-mailbox', {}));
  const mailbox = read.data ?? null;

  return (
    <Page>
      <PageHeader
        actions={
          <PressLink kind="plain" label="Mailbox settings" size="medium" to="/mailbox-settings" />
        }
        facts={
          mailbox === null ? null : (
            <>
              <p>{mailbox.address}</p>
              <p>Ask nixie to read a message.</p>
            </>
          )
        }
        title="Mailbox"
      />
      <ReadProblem read={read}>The mailbox did not load.</ReadProblem>
      {read.data === null ? (
        <Empty>No mailbox connected. Open Mailbox settings to connect one.</Empty>
      ) : null}
      <MailList />
    </Page>
  );
}

export function MailboxSettingsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'mail.read-mailbox', {}));
  const isCatchingUp = useCatchingUp('mail.read-mailbox');
  const isDisabled = read.isFetching || read.isError || isCatchingUp;

  // A disconnect needs a current address. An unfinished form stays through a failed refresh.
  const mailbox = read.isError ? null : read.data;

  return (
    <Page>
      <PageHeader back={<BackLink label="Mailbox" to="/mailbox" />} title="Mailbox settings" />
      {read.isPending ? <Loading>Loading the mailbox…</Loading> : null}
      <ReadProblem read={read}>The mailbox did not load.</ReadProblem>
      {read.data === null ? <ConnectForm isDisabled={isDisabled} /> : null}
      {mailbox === null || mailbox === undefined ? null : (
        <ConnectedMailbox
          isDisabled={isDisabled}
          key={JSON.stringify([mailbox.mailboxID, mailbox.connectedAtMs, mailbox.tokenFingerprint])}
          mailbox={mailbox}
        />
      )}
    </Page>
  );
}

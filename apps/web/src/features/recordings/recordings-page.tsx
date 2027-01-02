import { Icon, Loading, Notice, Page, PageHeader } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { AccountsLink } from '../../system/modules/accounts-link.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ListenerForm } from './listener-form.tsx';

// Who listens to a recording, and what a question costs.
export function RecordingsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'recordings.read', {}));
  const recordings = read.data;

  return (
    <Page>
      <PageHeader
        actions={<AccountsLink />}
        icon={<Icon name="mic" size="26" />}
        title="Recordings"
      />
      {read.isPending ? <Loading>Loading the recording settings…</Loading> : null}
      <ReadProblem read={read}>The recording settings did not load.</ReadProblem>
      {recordings === undefined || recordings.isConnected ? null : (
        <Notice title="The assistant can’t listen to recordings yet" tone="pink">
          {recordings.unavailable?.message ?? 'Choose an account and allow recordings for it.'} You
          can still attach recordings and use voice typing.
        </Notice>
      )}
      {recordings === undefined ? null : <ListenerForm recordings={recordings} />}
    </Page>
  );
}

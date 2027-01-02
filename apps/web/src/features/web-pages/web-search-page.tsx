import { Icon, Loading, Page, PageHeader } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { SearchKey } from './search-key.tsx';

// The key that nixie searches the web with.
export function WebSearchPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'web.connection', {}));

  return (
    <Page>
      <PageHeader icon={<Icon name="search" size="26" />} title="Web search" />
      {read.isPending ? <Loading>Loading the search key…</Loading> : null}
      <ReadProblem read={read}>The search key did not load.</ReadProblem>
      {read.data === undefined ? null : <SearchKey connection={read.data} />}
    </Page>
  );
}

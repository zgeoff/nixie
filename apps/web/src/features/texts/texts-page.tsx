import { Loading, Page, PageHeader } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ConnectedNumber } from './connected-number.tsx';

// The assistant's own phone number.
export function TextsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'texts.read-number', {}));

  return (
    <Page>
      <PageHeader
        icon={
          <svg
            width="26"
            height="26"
            viewBox="0 0 26 26"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            <path d="M7 4h12a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4h-8l-6 4v-5a4 4 0 0 1-2-3V8a4 4 0 0 1 4-4Z" />
            <path d="M8 10h10m-10 4h6" />
          </svg>
        }
        title="Texts"
      />
      {read.isPending ? <Loading>Loading the number…</Loading> : null}
      <ReadProblem read={read}>The number did not load.</ReadProblem>
      {read.data === undefined ? null : <ConnectedNumber number={read.data?.number ?? null} />}
    </Page>
  );
}

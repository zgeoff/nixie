import { Empty, List, Loading, Page, PageHeader, Section } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { ReadProblem } from '../act/read-problem.tsx';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { FailureRow } from './failure-row.tsx';
import { RefusedPlaceRow } from './refused-place-row.tsx';

// Each thing nixie does in the background that keeps failing, whether or not it has failed for long
// enough to show on every page, and each place that background work is kept from.
export function FailuresPage(): ReactNode {
  const nixie = useNixieClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const failing = status.data?.failing ?? [];
  const refusedPlaces = status.data?.refusedPlaces ?? [];

  // A try that fails for a new reason writes no event, and nor does a place that its work no longer
  // names, so the page in view reads both lists again.
  useEachMinute(() => {
    if (globalThis.document.visibilityState === 'visible') {
      void status.refetch();
    }
  });

  const isEmpty = status.isSuccess && failing.length === 0 && refusedPlaces.length === 0;

  return (
    <Page>
      <PageHeader title="What keeps failing" />
      {status.isPending ? <Loading>Loading what keeps failing…</Loading> : null}
      <ReadProblem read={status}>
        {status.data === undefined ? 'The list did not load.' : 'The list could be out of date.'}
      </ReadProblem>
      {isEmpty ? (
        <Empty isSearch title="Nothing keeps failing">
          Background work that fails shows here.
        </Empty>
      ) : null}
      <List aria-label="What keeps failing">
        {failing.map((entry) => (
          <FailureRow
            entry={entry}
            key={`${entry.worker} ${entry.send?.actionID ?? ''} ${entry.untilRestart ?? false}`}
          />
        ))}
      </List>
      {refusedPlaces.length === 0 ? null : (
        <Section title="Refused places">
          <p>Your rules kept this background work from reaching these places.</p>
          <List aria-label="Refused places">
            {refusedPlaces.map((place, index) => (
              <RefusedPlaceRow key={index} place={place} />
            ))}
          </List>
        </Section>
      )}
    </Page>
  );
}

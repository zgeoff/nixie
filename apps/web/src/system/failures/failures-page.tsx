import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { Pressable } from '../design/pressable/pressable.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { FailureSentence } from './failure-sentence.tsx';
import { RefusedPlaceSentence } from './refused-place-sentence.tsx';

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

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>What keeps failing</h1>
      {status.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading what keeps failing…
        </p>
      ) : null}
      {status.isError ? (
        <div role="alert" className={pageStyles.rowHeader}>
          <p>
            {status.data === undefined
              ? 'The list did not load.'
              : 'The list could be out of date.'}{' '}
            {describeRequestError(status.error)}
          </p>
          <Pressable
            kind="plain"
            size="small"
            label="Load it again"
            disabled={status.isFetching}
            onClick={() => {
              void status.refetch();
            }}
            type="button"
          />
        </div>
      ) : null}
      {status.isSuccess && failing.length === 0 && refusedPlaces.length === 0 ? (
        <div role="status" className={pageStyles.stack}>
          <p className={pageStyles.subheading}>Nothing keeps failing.</p>
          <p className={pageStyles.muted}>
            You’ll find background work that needs attention here. This page updates automatically.
          </p>
        </div>
      ) : null}
      <ul aria-label="What keeps failing" className={pageStyles.list}>
        {failing.map((entry) => (
          <li
            className={pageStyles.row}
            key={`${entry.worker} ${entry.send?.actionID ?? ''} ${entry.untilRestart ?? false}`}
          >
            <FailureSentence entry={entry} />
          </li>
        ))}
      </ul>
      {refusedPlaces.length === 0 ? null : (
        <section className={pageStyles.stack}>
          <h2 className={pageStyles.subheading}>Refused places</h2>
          <p className={pageStyles.muted}>
            Your rules kept this background work from reaching these places.
          </p>
          <ul aria-label="Refused places" className={pageStyles.list}>
            {refusedPlaces.map((place, index) => (
              <li className={pageStyles.row} key={index}>
                <RefusedPlaceSentence place={place} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

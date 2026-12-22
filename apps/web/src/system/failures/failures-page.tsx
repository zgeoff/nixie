import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildActQuery } from '../act/build-act-query.ts';
import { describeCallError } from '../errors/describe-call-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { FailureSentence } from './failure-sentence.tsx';
import { useEachMinute } from './use-each-minute.ts';

// Each thing nixie does in the background that keeps failing, whether or not it has failed for long
// enough to show on every page.
export function FailuresPage(): ReactNode {
  const nixie = useNixieClient();
  const status = useQuery(buildActQuery(nixie, 'kernel.status', {}));
  const failing = status.data?.failing ?? [];

  // A try that fails for a new reason writes no event, so the page in view reads the list again.
  // An index that stopped is never tried again, so its reason stays.
  useEachMinute(() => {
    const canChange = failing.some((entry) => entry.untilRestart !== true);

    if (canChange && globalThis.document.visibilityState === 'visible') {
      void status.refetch();
    }
  });

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>What keeps failing</h1>
      {status.isPending ? <p className={pageStyles.muted}>Loading what keeps failing…</p> : null}
      {status.isError ? (
        <p role="alert">
          The list did not load. {describeCallError(status.error)}{' '}
          <button
            onClick={() => {
              void status.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {status.isSuccess && failing.length === 0 ? (
        <p className={pageStyles.muted}>Nothing keeps failing.</p>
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
    </main>
  );
}

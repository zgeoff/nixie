import type { OutputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { useFreshRead } from '../act/use-fresh-read.ts';
import { describeCallError } from '../errors/describe-call-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { FailureSentence } from './failure-sentence.tsx';
import { RefusedPlaceSentence } from './refused-place-sentence.tsx';

// Each thing nixie does in the background that keeps failing, whether or not it has failed for long
// enough to show on every page, and each place that background work is kept from. A try that fails for
// a new reason writes no event, and nor does a place that its work no longer names.
export function FailuresPage(): ReactNode {
  const status = useFreshRead('kernel.status', {});

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>What keeps failing</h1>
      {match(status.shown)
        .with({ kind: 'loading' }, () => (
          <p className={pageStyles.muted}>Loading what keeps failing…</p>
        ))
        .with({ kind: 'unanswered' }, (unanswered) => (
          <p role="alert">
            nixie doesn’t answer, so this page can’t say what keeps failing.{' '}
            {unanswered.error === null ? null : describeCallError(unanswered.error)}{' '}
            <button className={pageStyles.button} onClick={status.readAgain} type="button">
              Load it again
            </button>
          </p>
        ))
        .with({ kind: 'read' }, (read) => <FailureLists status={read.value} />)
        .exhaustive()}
    </main>
  );
}

interface FailureListsProps {
  readonly status: OutputOf<'kernel.status'>;
}

function FailureLists(props: FailureListsProps): ReactNode {
  const failing = props.status.failing;
  const refusedPlaces = props.status.refusedPlaces;

  return (
    <>
      {failing.length === 0 ? <p className={pageStyles.muted}>Nothing keeps failing.</p> : null}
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
          <ul aria-label="Refused places" className={pageStyles.list}>
            {refusedPlaces.map((place, index) => (
              <li className={pageStyles.row} key={index}>
                <RefusedPlaceSentence place={place} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

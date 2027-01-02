import type { OutputOf } from '@heynixie/contract';
import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../shell/page-styles.ts';
import { ShownTime } from '../shell/shown-time.tsx';

export interface FailureSentenceProps {
  readonly entry: OutputOf<'kernel.status'>['failing'][number];
}

export function FailureSentence(props: FailureSentenceProps): ReactNode {
  const entry = props.entry;
  const failure = describeFailure(entry);

  return (
    <>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>{entry.send?.operation ?? entry.worker}</h2>
        <span
          className={css({
            backgroundColor: 'bright.yellow',
            color: 'text.onBright',
            borderRadius: 'chip',
            paddingInline: '10px',
            paddingBlock: '4px',
            textStyle: 'chip',
          })}
        >
          {failure.label}
        </span>
      </div>
      <p>{entry.reason}</p>
      {failure.detail === null ? null : <p>{failure.detail}</p>}
      <div className={pageStyles.rowHeader}>
        <p className={pageStyles.muted}>
          {entry.times > 1 ? 'Since' : 'At'} <ShownTime atMs={entry.sinceMs} />
          {entry.times > 1 ? ` · ${entry.times} failures` : null}
        </p>
        {entry.send === undefined ? null : (
          <Link
            className={pageStyles.sectionLink}
            to="/activity"
            search={{ action: entry.send.actionID }}
          >
            View action
          </Link>
        )}
      </div>
    </>
  );
}

function describeFailure(entry: FailureSentenceProps['entry']) {
  if (entry.send !== undefined) {
    return {
      label: 'Waiting to send',
      detail: 'nixie will check your rules again.',
    };
  }

  if (entry.untilRestart === true) {
    return { label: 'Stopped', detail: 'Search misses anything newer until nixie restarts.' };
  }

  if (entry.needsRebuild === true) {
    return {
      label: 'Incomplete',
      detail: 'nixie could not read part of this list. It rebuilds the list each time it starts.',
    };
  }

  if (entry.notRetried === true) {
    return { label: 'Failed', detail: 'nixie does not try it again.' };
  }

  return { label: 'Retrying', detail: null };
}

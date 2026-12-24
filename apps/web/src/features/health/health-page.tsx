import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { useFreshRead } from '../../system/act/use-fresh-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { BackupLine } from './backup-line.tsx';
import { formatHealthStatus } from './format-health-status.ts';
import { PartList } from './part-list.tsx';
import { ProviderLines } from './provider-lines.tsx';
import type { HealthRead } from './types.ts';

// Whether nixie is well, each part that isn't with its reason, and how the backups and the model
// providers stand.
export function HealthPage(): ReactNode {
  const health = useFreshRead('health.read', {});

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Health</h1>
      {match(health.shown)
        .with({ kind: 'loading' }, () => <p className={pageStyles.muted}>Reading how nixie is…</p>)
        .with({ kind: 'unanswered' }, (unanswered) => (
          <p role="alert">
            nixie doesn’t answer, so this page can’t say how it is.{' '}
            {unanswered.error === null ? null : describeCallError(unanswered.error)}{' '}
            <button className={pageStyles.button} onClick={health.readAgain} type="button">
              Read it again
            </button>
          </p>
        ))
        .with({ kind: 'read' }, (read) => <HealthDetail report={read.value} />)
        .exhaustive()}
    </main>
  );
}

interface HealthDetailProps {
  readonly report: HealthRead;
}

function HealthDetail(props: HealthDetailProps): ReactNode {
  const parts = props.report.parts;

  return (
    <>
      <p role="status">{formatHealthStatus(props.report)}</p>
      <PartList heading="Needs a look" parts={parts.filter((part) => !part.isReady)} />
      <PartList heading="Well" parts={parts.filter((part) => part.isReady)} />
      <BackupLine />
      <ProviderLines />
    </>
  );
}

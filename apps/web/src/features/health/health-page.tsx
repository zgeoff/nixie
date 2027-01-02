import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatSentenceStart } from '../../system/utils/format-sentence-start.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export function HealthPage(): ReactNode {
  const nixie = useNixieClient();
  const health = useQuery(buildOperationQuery(nixie, 'health.read', {}));

  return (
    <main className={pageStyles.page}>
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Health</h1>
        <Pressable
          label={health.isRefetching ? 'Reloading…' : 'Reload'}
          size="medium"
          kind="plain"
          disabled={health.isFetching}
          onClick={() => void health.refetch()}
        />
      </header>
      {health.isError && (
        <p role="alert">
          {health.data === undefined
            ? 'The health report did not load. Reload to try again.'
            : 'The health report did not reload. Showing the previous report.'}
        </p>
      )}
      {health.isPending && (
        <p role="status" className={pageStyles.muted}>
          Reading the health report…
        </p>
      )}
      {health.data !== undefined && <HealthReport {...health.data} />}
    </main>
  );
}

type Report = OutputOf<'health.read'>;

const summaries = {
  ready: 'nixie is ready',
  degraded: 'nixie is running with problems',
  unready: 'nixie is not ready',
} satisfies Record<Report['status'], string>;

const blocks = css({
  display: 'flex',
  alignItems: 'flex-end',
  flexWrap: 'wrap',
  gap: '4px',
  paddingInline: '6px',
  '& span': {
    width: '24px',
    height: '29px',
    borderTopRadius: '9px',
    borderBottomRadius: '5px',
    backgroundColor: 'bright.pink',
    borderWidth: 'picture',
    borderColor: 'border.block',
  },
  '& [data-ready=true]': { height: '16px', backgroundColor: 'bright.sky' },
});

const row = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) 7rem minmax(0,2fr)',
  alignItems: 'center',
  columnGap: '4',
  rowGap: '1',
  paddingBlock: '3',
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  _phone: { gridTemplateColumns: 'minmax(0,1fr) auto' },
});

const statusStyles = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  textStyle: 'noteStrong',
  _before: {
    content: '""',
    width: '12px',
    height: '12px',
    borderRadius: '4px',
    backgroundColor: 'bright.pink',
    borderColor: 'border.block',
    borderWidth: '1px',
  },
  '&[data-ready=true]': { color: 'text.muted', _before: { backgroundColor: 'bright.sky' } },
});

function HealthReport(report: Report): ReactNode {
  const parts = report.parts;

  if (parts.length === 0) {
    return (
      <div role="status" className={pageStyles.stack}>
        <p className={pageStyles.subheading}>nixie reports {report.status}</p>
        <p>No checks reported.</p>
      </div>
    );
  }

  const failing = parts.filter((part) => !part.isReady);
  const ready = parts.filter((part) => part.isReady);

  const ordered = [
    ...failing,
    ...ready.filter((part) => part.note !== undefined),
    ...ready.filter((part) => part.note === undefined),
  ];

  return (
    <>
      <div role="status" className={pageStyles.stack}>
        <div className={pageStyles.rowHeader}>
          <p className={pageStyles.subheading}>{summaries[report.status]}</p>
          <p className={css({ textStyle: 'panelTitle', color: 'text.muted' })}>
            {`${String(ready.length)} of ${String(parts.length)} ready`}
          </p>
        </div>
        <div aria-hidden="true">
          <div className={blocks}>
            {ordered.map((part) => (
              <span
                key={part.part}
                data-ready={part.isReady}
                title={formatSentenceStart(part.part)}
              />
            ))}
          </div>
          <Ground />
        </div>
      </div>
      <section>
        <ListHeading title="Health checks" detail={parts.length} />
        <ul aria-label="Health checks" className={pageStyles.list}>
          {ordered.map((part) => {
            const note = part.isReady ? part.note : formatSentenceStart(part.reason);

            return (
              <li key={part.part} className={row}>
                <span className={css({ textStyle: 'menuPlace' })}>
                  {formatSentenceStart(part.part)}
                </span>
                <span className={statusStyles} data-ready={part.isReady}>
                  {part.isReady ? 'Ready' : 'Not ready'}
                </span>
                {note === undefined ? null : (
                  <span
                    className={css({
                      textStyle: 'listDetail',
                      color: part.isReady ? 'text.muted' : 'text',
                      _phone: { gridColumn: '1 / -1' },
                    })}
                  >
                    {note}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

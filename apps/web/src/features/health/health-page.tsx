import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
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

  const ready = parts.filter((part) => part.isReady);
  const other = ready.filter((part) => part.note === undefined);

  const noted = ready.flatMap((part) =>
    part.note === undefined ? [] : [{ part: part.part, text: part.note }],
  );

  const failing = parts.filter((part) => !part.isReady);
  const label = noted.length === 0 ? 'Ready checks' : 'Other ready checks';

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
            {[...failing, ...ready].map((part) => (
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
      {failing.length > 0 && (
        <PartLines
          label="Not ready"
          lines={failing.map((part) => ({
            part: part.part,
            text: formatSentenceStart(part.reason),
          }))}
        />
      )}
      {noted.length > 0 && <PartLines label="Notes from ready checks" lines={noted} />}
      {other.length > 0 && (
        <Disclosure label={label} detail={other.length}>
          <ul aria-label={label} className={css({ display: 'flex', flexWrap: 'wrap', gap: '2' })}>
            {other.map((part) => (
              <li
                key={part.part}
                className={css({
                  backgroundColor: 'bg.slip',
                  borderRadius: 'chip',
                  textStyle: 'noteStrong',
                  paddingBlock: '2',
                  paddingInline: '3',
                  maxWidth: 'full',
                })}
              >
                {formatSentenceStart(part.part)}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  );
}

interface PartLine {
  readonly part: string;
  readonly text: string;
}

interface PartLinesProps {
  readonly label: string;
  readonly lines: readonly PartLine[];
}

const list = css({
  display: 'grid',
  '& > div': {
    display: 'grid',
    gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(8rem,1fr) minmax(0,3fr)' },
    gap: { base: '4px', md: '18px' },
    paddingBlock: '14px',
    borderBottomWidth: '1px',
    borderColor: 'border.hairline',
  },
  '& dd': { textStyle: 'listWords' },
  '&[aria-label="Not ready"] dt::before': {
    content: '""',
    display: 'inline-block',
    height: '10px',
    width: '14px',
    marginRight: '8px',
    borderRadius: '4px',
    backgroundColor: 'bright.pink',
  },
});

const term = css({ textStyle: 'panelTitle' });

function PartLines(props: PartLinesProps): ReactNode {
  return (
    <section>
      <ListHeading title={props.label} detail={props.lines.length} />
      <dl aria-label={props.label} className={list}>
        {props.lines.map((line) => (
          <div key={line.part}>
            <dt className={term}>{formatSentenceStart(line.part)}</dt>
            <dd>{line.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

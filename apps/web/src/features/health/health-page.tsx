import type { OutputOf } from '@heynixie/contract';
import {
  Badge,
  Empty,
  Ground,
  List,
  ListHeading,
  Loading,
  Page,
  PageHeader,
  Pressable,
  Row,
  Section,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { formatSentenceStart } from '../../system/utils/format-sentence-start.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export function HealthPage(): ReactNode {
  const nixie = useNixieClient();
  const health = useQuery(buildOperationQuery(nixie, 'health.read', {}));

  return (
    <Page>
      <PageHeader
        actions={
          <Pressable
            label={health.isRefetching ? 'Reloading…' : 'Reload'}
            size="medium"
            kind="plain"
            disabled={health.isFetching}
            onClick={() => void health.refetch()}
          />
        }
        title="Health"
      />
      <ReadProblem read={health}>
        {health.data === undefined
          ? 'The health report did not load.'
          : 'The health report did not reload. This is the previous one.'}
      </ReadProblem>
      {health.isPending && <Loading>Loading the health report…</Loading>}
      {health.data !== undefined && <HealthReport {...health.data} />}
    </Page>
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
      <div role="status">
        <Empty title={`nixie reports ${report.status}`}>No checks reported.</Empty>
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
      <div role="status">
        <ListHeading
          actions={`${String(ready.length)} of ${String(parts.length)} ready`}
          title={summaries[report.status]}
        />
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
      <Section title="Health checks" detail={parts.length}>
        <List aria-label="Health checks" density="compact">
          {ordered.map((part) => (
            <Row
              end={part.isReady ? 'Ready' : <Badge tone="pink">Not ready</Badge>}
              facts={part.isReady ? part.note : formatSentenceStart(part.reason)}
              key={part.part}
              title={formatSentenceStart(part.part)}
            />
          ))}
        </List>
      </Section>
    </>
  );
}

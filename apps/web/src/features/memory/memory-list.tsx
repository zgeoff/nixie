import { LoadMore, Loading, Section } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { MemoryRows } from './memory-rows.tsx';
import type { MemoryResultsProps } from './types.ts';
import { useMemoryPages } from './use-memory-pages.ts';
import type { MemoryListSource } from './use-memory-pages.ts';
import { useReadySignal } from './use-ready-signal.ts';

export interface MemoryListProps extends MemoryResultsProps {
  readonly title: string;
  readonly source: MemoryListSource;
  readonly empty: string;
}

const overviewLimit = 9;

export function MemoryList(props: MemoryListProps): ReactNode {
  const pages = useMemoryPages(props.source, props.search.whose);
  const [isExpanded, setExpanded] = useState(false);
  const isNew = props.source.kind === 'state' && props.source.state === 'new';
  const isShort = isNew && !isExpanded && pages.rows.length > overviewLimit;
  const rows = isShort ? pages.rows.slice(0, overviewLimit) : pages.rows;

  useReadySignal({ hasLoaded: pages.hasLoaded, isError: pages.read.isError }, props.onSettled);

  return (
    <Section
      detail={
        <>
          {pages.total === null || pages.total === 0 ? null : `${rows.length} of ${pages.total}`}
          {pages.sinceMs === null ? null : (
            <>
              {' '}
              nixie counts what comes up since <ShownTime atMs={pages.sinceMs} />.
            </>
          )}
        </>
      }
      title={props.title}
    >
      {pages.read.isPending ? <Loading>Loading…</Loading> : null}
      <ReadProblem read={pages.read}>The list did not load.</ReadProblem>
      {pages.hasLoaded ? (
        <MemoryRows
          empty={props.empty}
          isWaiting={props.isWaiting}
          label={props.title}
          onPicked={() => {
            setExpanded(true);
          }}
          rows={rows}
          search={props.search}
        />
      ) : null}
      {isShort || pages.hasMore ? (
        <LoadMore
          failure={
            pages.moreError === null
              ? undefined
              : `The next page did not load. ${describeRequestError(pages.moreError)}`
          }
          isLoading={pages.isLoadingMore}
          label="Show more"
          onLoad={() => {
            setExpanded(true);

            if (!isShort) {
              pages.loadMore();
            }
          }}
        />
      ) : null}
    </Section>
  );
}

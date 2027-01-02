import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { MemoryRows } from './memory-rows.tsx';
import type { MemorySearch } from './types.ts';
import { useMemoryPages } from './use-memory-pages.ts';
import type { MemoryListSource } from './use-memory-pages.ts';

export interface MemoryListProps {
  readonly title: string;
  readonly source: MemoryListSource;
  readonly search: MemorySearch;
  readonly empty: string;
}

const overviewLimit = 9;

export function MemoryList(props: MemoryListProps): ReactNode {
  const pages = useMemoryPages(props.source, props.search.whose);
  const [isExpanded, setExpanded] = useState(false);
  const isNew = props.source.kind === 'state' && props.source.state === 'new';
  const isShort = isNew && !isExpanded && pages.rows.length > overviewLimit;
  const rows = isShort ? pages.rows.slice(0, overviewLimit) : pages.rows;

  return (
    <section aria-label={props.title} className={pageStyles.stack}>
      <div className={css({ alignItems: 'baseline', display: 'flex', flexWrap: 'wrap', gap: '3' })}>
        <h2 className={pageStyles.subheading}>{props.title}</h2>
        {pages.total === null || pages.total === 0 ? null : (
          <span className={pageStyles.muted}>
            {rows.length} of {pages.total}
          </span>
        )}
      </div>
      {pages.sinceMs === null ? null : (
        <p className={pageStyles.muted}>
          nixie counts what comes up since <ShownTime atMs={pages.sinceMs} />.
        </p>
      )}
      {pages.isPending ? <p className={pageStyles.muted}>Loading…</p> : null}
      {pages.error === null ? null : (
        <div className={pageStyles.actions}>
          <p role="alert">
            {pages.isMoreError ? 'The next page did not load.' : 'The list did not load.'}{' '}
            {describeRequestError(pages.error)}
          </p>
          {pages.isMoreError ? null : (
            <button type="button" className={pageStyles.button} onClick={pages.retry}>
              Try again
            </button>
          )}
        </div>
      )}
      {pages.isPending || (pages.error !== null && !pages.isMoreError) ? null : (
        <MemoryRows
          onPicked={() => {
            setExpanded(true);
          }}
          empty={props.empty}
          label={props.title}
          rows={rows}
          search={props.search}
        />
      )}
      {(isShort || pages.hasMore) && (pages.isMoreError || pages.error === null) ? (
        <button
          className={pageStyles.button}
          disabled={pages.isLoadingMore}
          onClick={() => {
            setExpanded(true);

            if (!isShort) {
              pages.loadMore();
            }
          }}
          type="button"
        >
          {pages.isLoadingMore ? 'Loading…' : 'Show more'}
        </button>
      ) : null}
    </section>
  );
}

import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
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

export function MemoryList(props: MemoryListProps): ReactNode {
  const pages = useMemoryPages(props.source, props.search.whose);

  return (
    <section aria-label={props.title} className={pageStyles.stack}>
      <div className={css({ alignItems: 'baseline', display: 'flex', flexWrap: 'wrap', gap: '3' })}>
        <h2 className={pageStyles.subheading}>{props.title}</h2>
        {pages.total === null || pages.total === 0 ? null : (
          <span className={pageStyles.muted}>
            {pages.rows.length} of {pages.total}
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
        <p role="alert">The list did not load. {describeRequestError(pages.error)}</p>
      )}
      {pages.isPending || pages.error !== null ? null : (
        <MemoryRows
          empty={props.empty}
          label={props.title}
          rows={pages.rows}
          search={props.search}
        />
      )}
      {pages.hasMore ? (
        <button
          className={pageStyles.button}
          disabled={pages.isLoadingMore}
          onClick={pages.loadMore}
          type="button"
        >
          {pages.isLoadingMore ? 'Loading…' : 'Show more'}
        </button>
      ) : null}
    </section>
  );
}

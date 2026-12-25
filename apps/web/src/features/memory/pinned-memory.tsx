import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MemoryRows } from './memory-rows.tsx';
import { toMemoryRow } from './to-memory-row.ts';
import type { MemorySearch } from './types.ts';

export interface PinnedMemoryProps {
  readonly search: MemorySearch;
}

// What is in front of the assistant all the time, and how full the space for it is. The space holds few
// items, so one page shows them.
export function PinnedMemory(props: PinnedMemoryProps): ReactNode {
  const nixie = useNixieClient();
  const pinned = useQuery(buildOperationQuery(nixie, 'memory.list', { state: 'pinned' }));
  const core = pinned.data?.core;

  return (
    <section aria-label="Pinned" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Pinned</h2>
      {pinned.isPending ? <p className={pageStyles.muted}>Loading…</p> : null}
      {pinned.isError ? (
        <p role="alert">The pinned items did not load. {describeRequestError(pinned.error)}</p>
      ) : null}
      {core === undefined ? null : (
        <p className={pageStyles.muted}>
          <meter aria-label="Pinned space used" max={core.budgetTokens} value={core.tokens} />{' '}
          {core.tokens} of {core.budgetTokens} tokens used
        </p>
      )}
      {pinned.data === undefined ? null : (
        <MemoryRows
          empty="Nothing is pinned."
          label="Pinned items"
          rows={pinned.data.items.map((listed) => toMemoryRow(listed))}
          search={props.search}
        />
      )}
    </section>
  );
}

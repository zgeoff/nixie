import { useIsMutating } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import { css } from '../../styled-system/css';
import { MemoryRow as MemoryListRow } from '../../system/design/memory-row/memory-row.tsx';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MEMORY_FORGET_KEY } from './constants.ts';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatMemorySubject } from './format-memory-meta.ts';
import { MemoryBulkActions } from './memory-bulk-actions.tsx';
import type { MemoryRow, MemorySearch } from './types.ts';

export interface MemoryRowsProps {
  readonly label: string;
  readonly onPicked?: () => void;
  readonly isSearching?: boolean;
  readonly rows: readonly MemoryRow[];

  // what the page shows now, which stays as an item opens
  readonly search: MemorySearch;

  // the words for a list with nothing in it
  readonly empty: string;
}

const selection = css({
  _empty: { display: 'none' },
  bottom: '2',
  position: 'sticky',
  zIndex: '2',
  padding: '10px',
  maxHeight: '35dvh',
  overflowY: 'auto',
  scrollbarWidth: 'thin',
});

// A list of items. Each opens on its own, and you tick several to change them at once.
export function MemoryRows(props: MemoryRowsProps): ReactNode {
  const [tickedIDs, setTickedIDs] = useState<ReadonlySet<string>>(new Set());
  const [didForget, setForgot] = useState(false);
  const [query, setQuery] = useState(props.search.query);

  if (query !== props.search.query) {
    setQuery(props.search.query);
    setTickedIDs(new Set());
    setForgot(false);
  }

  // a change of the ticks would take the forget they started off the page
  const isForgetting = useIsMutating({ mutationKey: MEMORY_FORGET_KEY }) > 0;
  const forgotten = useContext(ForgottenItemsContext);
  const owners = useItemOwners();

  const visible = props.rows.filter(
    (row) => row.held === null || !forgotten.itemIDs.has(row.itemID),
  );

  const ticked = visible.filter((row) => row.held !== null && tickedIDs.has(row.itemID));

  return (
    <>
      {visible.length === 0 ? <p className={pageStyles.muted}>{props.empty}</p> : null}
      <ul aria-label={props.label} className={pageStyles.list}>
        {visible.map((row) => (
          <MemoryListRow
            key={row.itemID}
            label={row.shortID}
            detail={
              <span className={css({ display: 'grid', gap: '1' })}>
                {row.topic === undefined || row.topic === '' ? null : (
                  <span className={css({ color: 'text', fontWeight: 'medium' })}>{row.topic}</span>
                )}
                <span className={css({ display: 'flex', columnGap: '3', flexWrap: 'wrap' })}>
                  {row.held?.state === 'retired' ? <strong>Retired</strong> : null}
                  {row.subject === null ? null : <span>{formatMemorySubject(row.subject)}</span>}
                  {row.meta === undefined ? null : <span>{row.meta}</span>}
                  <span>{formatOwnerParts(row.owned, owners).join(' · ')}</span>
                </span>
              </span>
            }
            isDisabled={isForgetting || props.isSearching === true}
            isPicked={tickedIDs.has(row.itemID)}
            onPick={
              row.held === null
                ? undefined
                : (picked) => {
                    const next = new Set(tickedIDs);

                    if (picked) {
                      props.onPicked?.();
                      next.add(row.itemID);
                    } else {
                      next.delete(row.itemID);
                    }

                    setTickedIDs(next);
                  }
            }
          >
            {row.subject === null ? (
              <span>{row.title}</span>
            ) : (
              <Link
                aria-label={row.title}
                data-memory-item={row.itemID}
                search={{ ...props.search, item: row.itemID }}
                to="/memory"
              >
                <span>{row.title}</span>
                {row.preview === undefined ? null : (
                  <span className={css({ textStyle: 'note', color: 'text.muted', lineClamp: '2' })}>
                    {row.preview}
                  </span>
                )}
              </Link>
            )}
          </MemoryListRow>
        ))}
      </ul>
      {/* A tick or an untick closes an open confirmation, which speaks of the items ticked before it.
          A ticked item that leaves the list closes nothing, so what a change left stays in view. */}
      {tickedIDs.size === 0 ? null : (
        <div className={selection}>
          <MemoryBulkActions
            key={[...tickedIDs].join(' ')}
            onClear={() => {
              setTickedIDs(new Set());
            }}
            onDone={(change) => {
              setTickedIDs(new Set());
              setForgot(change === 'forget');
            }}
            rows={ticked}
          />
        </div>
      )}
      {didForget && tickedIDs.size === 0 ? <AfterForgetLines /> : null}
    </>
  );
}

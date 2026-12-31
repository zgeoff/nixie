import { useIsMutating } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import { css } from '../../styled-system/css';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MEMORY_FORGET_KEY } from './constants.ts';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { MemoryBulkActions } from './memory-bulk-actions.tsx';
import type { MemoryRow, MemorySearch } from './types.ts';

export interface MemoryRowsProps {
  readonly label: string;
  readonly rows: readonly MemoryRow[];

  // what the page shows now, which stays as an item opens
  readonly search: MemorySearch;

  // the words for a list with nothing in it
  readonly empty: string;
}

const line = css({
  alignItems: 'flex-start',
  display: 'flex',
  gap: '3',
  '& input': { accentColor: 'link', flexShrink: '0', marginTop: '1', width: '5', height: '5' },
  '& :is(a, input)': { scrollMarginBlock: '8rem' },
});

const words = css({ display: 'grid', gap: '1', minWidth: '0', flex: '1' });

const itemLink = css({
  fontSize: 'lg',
  fontWeight: 'semibold',
  fontFamily: 'name',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  _hover: { color: 'link' },
  _after: { content: '"›"', color: 'textMuted', flexShrink: '0' },
});

const selection = css({
  bottom: '2',
  position: 'sticky',
  backgroundColor: 'surface',
  borderRadius: '2xl',
  borderWidth: '1px',
  padding: '3',
  maxHeight: '35dvh',
  overflowY: 'auto',
  scrollbarWidth: 'thin',
});

// A list of items. Each opens on its own, and you tick several to change them at once.
export function MemoryRows(props: MemoryRowsProps): ReactNode {
  const [tickedIDs, setTickedIDs] = useState<ReadonlySet<string>>(new Set());
  const [didForget, setForgot] = useState(false);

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
          <li aria-label={row.shortID} className={pageStyles.row} key={row.itemID}>
            <div className={line}>
              {row.held === null ? null : (
                <input
                  aria-label={`Pick ${row.shortID}`}
                  checked={tickedIDs.has(row.itemID)}
                  disabled={isForgetting}
                  onChange={(event) => {
                    const next = new Set(tickedIDs);

                    if (event.target.checked) {
                      next.add(row.itemID);
                    } else {
                      next.delete(row.itemID);
                    }

                    setTickedIDs(next);
                  }}
                  type="checkbox"
                />
              )}
              <div className={words}>
                {row.subject === null ? (
                  <span>{row.title}</span>
                ) : (
                  <Link
                    className={itemLink}
                    search={{ ...props.search, item: row.itemID }}
                    to="/memory"
                  >
                    {row.title}
                  </Link>
                )}
                <span className={pageStyles.muted}>
                  {[row.meta, ...formatOwnerParts(row.owned, owners)].join(' · ')}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {/* A tick or an untick closes an open confirmation, which speaks of the items ticked before it.
          A ticked item that leaves the list closes nothing, so what a change left stays in view. */}
      {tickedIDs.size === 0 ? null : (
        <div className={selection}>
          <MemoryBulkActions
            key={[...tickedIDs].join(' ')}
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

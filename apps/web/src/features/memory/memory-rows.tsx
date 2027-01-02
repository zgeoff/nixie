import { Badge, Empty, List, Row, TickBox } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useIsMutating } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { InlineLink } from '../../system/links/inline-link.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { MEMORY_FORGET_KEY } from './constants.ts';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatMemorySubject } from './format-memory-meta.ts';
import { MemoryBulkActions } from './memory-bulk-actions.tsx';
import type { MemoryRow, MemorySearch } from './types.ts';

export interface MemoryRowsProps {
  readonly label: string;
  readonly onPicked?: () => void;

  // while another list loads in place of this one
  readonly isWaiting: boolean;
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

  if (props.isWaiting && tickedIDs.size > 0) {
    setTickedIDs(new Set());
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
      {visible.length === 0 ? (
        <Empty isSearch={props.search.query !== undefined}>{props.empty}</Empty>
      ) : null}
      <List aria-label={props.label}>
        {visible.map((row) => {
          const details = [
            row.topic,
            row.subject === null ? null : formatMemorySubject(row.subject),
            row.meta,
            ...formatOwnerParts(row.owned, owners),
          ].filter(Boolean);

          return (
            <Row
              aria-label={row.shortID}
              facts={
                <>
                  {row.preview === undefined ? null : (
                    <p className={css({ lineClamp: '2' })}>{row.preview}</p>
                  )}
                  <p>{details.join(' · ')}</p>
                </>
              }
              key={row.itemID}
              lead={
                row.held === null ? null : (
                  <TickBox
                    disabled={isForgetting}
                    isTicked={tickedIDs.has(row.itemID)}
                    label={`Pick ${row.shortID}`}
                    onTick={(picked) => {
                      const next = new Set(tickedIDs);

                      if (picked) {
                        props.onPicked?.();
                        next.add(row.itemID);
                      } else {
                        next.delete(row.itemID);
                      }

                      setTickedIDs(next);
                    }}
                  />
                )
              }
              linkArea="row"
              mark={row.held?.state === 'retired' ? <Badge tone="plain">Retired</Badge> : null}
              title={
                row.subject === null ? (
                  row.title
                ) : (
                  <InlineLink
                    data-memory-item={row.itemID}
                    search={{ ...props.search, item: row.itemID }}
                    to="/memory"
                  >
                    {row.title}
                  </InlineLink>
                )
              }
            />
          );
        })}
      </List>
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

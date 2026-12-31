import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { SystemSwitch } from '../../system/owners/system-switch.tsx';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatMemoryMeta } from './format-memory-meta.ts';
import { MemoryChangeConfirmation } from './memory-change-confirmation.tsx';
import { MemoryEditForm } from './memory-edit-form.tsx';
import { MemoryHistory } from './memory-history.tsx';
import { MemorySources } from './memory-sources.tsx';
import { MemoryWriter } from './memory-writer.tsx';
import type { MemoryChange, MemoryItem } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

export interface MemoryItemViewProps {
  readonly itemID: string;
  readonly onClosed: () => void;
}

const opened = css({
  backgroundColor: 'surface',
  borderRadius: '2xl',
  padding: { base: '4', md: '6' },
  scrollMarginTop: '3',
  '& textarea, & input:not([type=checkbox])': { backgroundColor: 'canvas' },
});

// One item as memory holds it now, with each change the owner may make at the version shown. A
// change made since comes back refused as stale, and the item reads again.
export function MemoryItemView(props: MemoryItemViewProps): ReactNode {
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<true | null>(null);
  const removed = useContext(ForgottenItemsContext);
  const isForgotten = forgotten !== null || removed.itemIDs.has(props.itemID);
  const panel = useRef<HTMLElement>(null);

  // An item opens above its list even if the link was several pages down.
  useEffect(() => {
    panel.current?.focus();
  }, [props.itemID]);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'memory.recall', {
      itemIDs: [props.itemID],
      includeRetired: true,
      includeHistory: true,
    }),
    enabled: !isForgotten,
  });

  const item = (read.data?.kind === 'recalled' ? read.data.items : []).find(
    (candidate) => candidate.itemID === props.itemID,
  );

  return (
    <section
      aria-label="Opened item"
      className={`${opened} ${pageStyles.stack}`}
      ref={panel}
      tabIndex={-1}
    >
      <h2 className={pageStyles.subheading}>Opened item</h2>
      {isForgotten ? <p role="status">The item is forgotten.</p> : null}
      {isForgotten ? <AfterForgetLines /> : null}
      {!isForgotten && read.isPending ? (
        <p className={pageStyles.muted}>Loading the item…</p>
      ) : null}
      {!isForgotten && read.isError ? (
        <p role="alert">The item did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {!isForgotten && read.isSuccess && item === undefined ? (
        <p role="alert">
          This item is forgotten, or nixie can't read its words. Tick it in its list to forget it.
        </p>
      ) : null}
      {isForgotten || item === undefined ? null : (
        <MemoryItemBody
          item={item}
          onForgotten={() => {
            setForgotten(true);
          }}
        />
      )}
      <button className={pageStyles.button} onClick={props.onClosed} type="button">
        Close
      </button>
    </section>
  );
}

interface MemoryItemBodyProps {
  readonly item: MemoryItem;
  readonly onForgotten: () => void;
}

interface OpenedChange {
  readonly change: MemoryChange;
  readonly version: number;
}

const changeLabels = {
  retire: 'Retire',
  restore: 'Restore',
  forget: 'Forget',
} as const satisfies Record<MemoryChange, string>;

function MemoryItemBody(props: MemoryItemBodyProps): ReactNode {
  const item = props.item;
  const isCatchingUp = useCatchingUp('memory.recall');
  const owners = useItemOwners();
  const mark = usePress('memory.mark-system', item);
  const refresh = useRefreshMemory();

  // the change the owner opened, with the version shown then, so a read that lands while the
  // confirmation is open can't move the change onto a version the owner never saw
  const [openedChange, setOpenedChange] = useState<OpenedChange | null>(null);
  const changes: MemoryChange[] = [item.state === 'active' ? 'retire' : 'restore', 'forget'];

  return (
    <>
      <p className={css({ whiteSpace: 'pre-wrap' })}>{item.text}</p>
      <p className={pageStyles.muted}>
        {[formatMemoryMeta(item), ...formatOwnerParts(item, owners)].join(' · ')}
      </p>
      <SystemSwitch
        change={async (isSystem) => {
          try {
            await runOperation(mark, {
              items: [{ itemID: item.itemID, version: item.version }],
              isSystem,
            });
          } finally {
            await refresh();
          }
        }}
        isDisabled={isCatchingUp}
        isSystem={item.isSystem}
      />
      <PressWait press={mark} />
      <p className={pageStyles.muted}>
        Topic {item.topic === '' ? 'none' : item.topic}
        {item.untilMs === null ? null : (
          <>
            {' · true until '}
            <ShownTime atMs={item.untilMs} />
          </>
        )}
        {' · '}
        <MemoryWriter written={item} />
      </p>
      {item.quote === undefined ? null : <q>{item.quote}</q>}
      <MemorySources sources={item.sources} />
      {openedChange === null ? (
        <div className={pageStyles.actions}>
          {changes.map((next) => (
            <button
              className={pageStyles.button}
              disabled={isCatchingUp}
              key={next}
              onClick={() => {
                setOpenedChange({ change: next, version: item.version });
              }}
              type="button"
            >
              {changeLabels[next]}
            </button>
          ))}
        </div>
      ) : (
        <MemoryChangeConfirmation
          change={openedChange.change}
          item={item}
          onClosed={() => {
            setOpenedChange(null);
          }}
          version={openedChange.version}
          onForgotten={props.onForgotten}
        />
      )}
      <MemoryEditForm item={item} />
      <MemoryHistory item={item} />
    </>
  );
}

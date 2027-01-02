import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { MemoryCard } from '../../system/design/memory-card/memory-card.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { SystemSwitch } from '../../system/owners/system-switch.tsx';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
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
  readonly whose?: string | undefined;
  readonly onClosed: () => void;
}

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
      ...toWhoseInput(props.whose),
      includeRetired: true,
      includeHistory: true,
    }),
    enabled: !isForgotten,
  });

  const item = (read.data?.kind === 'recalled' ? read.data.items : []).find(
    (candidate) => candidate.itemID === props.itemID,
  );

  return (
    <MemoryCard aria-label="Opened item" ref={panel} tabIndex={-1}>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr) auto',
          gap: '3',
          alignItems: 'start',
        })}
      >
        <h2 className={pageStyles.subheading}>
          {!isForgotten && item !== undefined && item.gist !== '' ? item.gist : 'Opened item'}
        </h2>
        <Pressable kind="plain" size="small" label="Close" onClick={props.onClosed} />
      </div>
      {isForgotten ? <p role="status">The item is forgotten.</p> : null}
      {isForgotten ? <AfterForgetLines /> : null}
      {!isForgotten && read.isPending ? (
        <p className={pageStyles.muted}>Loading the item…</p>
      ) : null}
      {!isForgotten && read.isError ? (
        <div className={pageStyles.actions}>
          <p role="alert">The item did not load. {describeRequestError(read.error)}</p>
          <Pressable
            kind="plain"
            size="small"
            label="Reload item"
            onClick={() => {
              void read.refetch();
            }}
          />
        </div>
      ) : null}
      {!isForgotten && read.isSuccess && item === undefined ? (
        <p role="alert">
          {props.whose === undefined
            ? "This item is forgotten, or nixie can't read its words. Tick it in its list to forget it."
            : 'This item isn’t available in this selection. Check Whose or open it from another list.'}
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
    </MemoryCard>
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
      <div className={pageStyles.actions}>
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
        <span className={pageStyles.muted}>Every agent can use a system memory.</span>
      </div>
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
      <MemoryHistory item={item} />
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
    </>
  );
}

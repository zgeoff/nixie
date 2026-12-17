import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildActKey, buildActQuery } from '../../system/act/build-act-query.ts';
import { runAct } from '../../system/act/run-act.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatMemoryMeta } from './format-memory-meta.ts';
import type { MemoryItem } from './types.ts';

export interface MemoryItemViewProps {
  readonly itemID: string;
  readonly onClosed: () => void;
}

const opened = css({ borderRadius: 'lg', borderWidth: '1px', padding: '4' });

// One item as memory holds it now, with each change the owner may make at the version shown. A
// change made since comes back refused as stale, and the item reads again.
export function MemoryItemView(props: MemoryItemViewProps): ReactNode {
  const nixie = useNixieClient();
  const [isForgotten, setForgotten] = useState(false);

  const read = useQuery({
    ...buildActQuery(nixie, 'memory.recall', {
      items: [props.itemID],
      includeRetired: true,
      includeHistory: true,
    }),
    enabled: !isForgotten,
  });

  const item = read.data?.items.find((candidate) => candidate.itemID === props.itemID);

  return (
    <section aria-label="Opened item" className={`${opened} ${pageStyles.stack}`}>
      <h2 className={pageStyles.subheading}>Opened item</h2>
      {isForgotten ? <p role="status">The item is forgotten.</p> : null}
      {!isForgotten && read.isPending ? (
        <p className={pageStyles.muted}>Loading the item…</p>
      ) : null}
      {!isForgotten && read.isError ? (
        <p role="alert">The item did not load. {describeCallError(read.error)}</p>
      ) : null}
      {!isForgotten && read.isSuccess && item === undefined ? (
        <p role="alert">This item is gone. It may be forgotten.</p>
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

type Change = 'pin' | 'unpin' | 'retire' | 'restore' | 'forget';

interface OpenedChange {
  readonly change: Change;
  readonly version: number;
}

const changeLabels = {
  pin: 'Pin',
  unpin: 'Unpin',
  retire: 'Retire',
  restore: 'Restore',
  forget: 'Forget',
} as const satisfies Record<Change, string>;

function MemoryItemBody(props: MemoryItemBodyProps): ReactNode {
  const item = props.item;
  const actors = useActors();

  // the change the owner opened, with the version shown then, so a read that lands while the
  // confirmation is open can't move the change onto a version the owner never saw
  const [openedChange, setOpenedChange] = useState<OpenedChange | null>(null);

  const changes: Change[] = [
    item.isPinned ? 'unpin' : 'pin',
    item.state === 'active' ? 'retire' : 'restore',
    'forget',
  ];

  return (
    <>
      <p className={css({ whiteSpace: 'pre-wrap' })}>{item.text}</p>
      <p className={pageStyles.muted}>{formatMemoryMeta(item)}</p>
      <p className={pageStyles.muted}>
        Topic {item.topic === '' ? 'none' : item.topic}
        {item.untilMs === null ? null : (
          <>
            {' · true until '}
            <ShownTime atMs={item.untilMs} />
          </>
        )}
      </p>
      {openedChange === null ? (
        <div className={pageStyles.actions}>
          {changes.map((next) => (
            <button
              className={pageStyles.button}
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
          itemID={item.itemID}
          onClosed={() => {
            setOpenedChange(null);
          }}
          version={openedChange.version}
          onForgotten={props.onForgotten}
        />
      )}
      <details>
        <summary className={css({ cursor: 'pointer', fontSize: 'sm' })}>History</summary>
        <ol className={pageStyles.list}>
          {(item.history ?? []).toReversed().map((version) => (
            <li className={pageStyles.row} key={version.version}>
              {version.isRemoved ? (
                <span className={pageStyles.muted}>Version {version.version} was removed.</span>
              ) : (
                <>
                  <span className={pageStyles.muted}>
                    Version {version.version} by{' '}
                    {formatActor(version.actorID, actors.youID, actors.labels)} ·{' '}
                    <ShownTime atMs={version.atMs} />
                  </span>
                  <span className={css({ whiteSpace: 'pre-wrap' })}>
                    {version.text ?? 'No words kept.'}
                  </span>
                </>
              )}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}

// v1's words for each change.
const questions = {
  pin: 'Pin this item? Every session opens with it.',
  unpin: 'Unpin this item? Sessions stop opening with it.',
  retire: 'Retire this item? Recalls stop finding it, and you can restore it.',
  restore: 'Restore this item? Recalls find it again.',
  forget: 'Forget this item for good? You cannot undo it. Its text goes from every version.',
} as const satisfies Record<Change, string>;

const confirmLabels = {
  pin: 'Pin this item',
  unpin: 'Unpin this item',
  retire: 'Retire this item',
  restore: 'Restore this item',
  forget: 'Forget for good',
} as const satisfies Record<Change, string>;

interface MemoryChangeConfirmationProps {
  readonly change: Change;
  readonly itemID: string;

  // the version shown when the owner opened the confirmation
  readonly version: number;
  readonly onClosed: () => void;
  readonly onForgotten: () => void;
}

function MemoryChangeConfirmation(props: MemoryChangeConfirmationProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const reference = { item: props.itemID, version: props.version };

  const write = useMutation({
    mutationFn: async (change: Change): Promise<void> => {
      await match(change)
        .with('pin', () => runAct(nixie, 'memory.pin', { ...reference, isPinned: true }))
        .with('unpin', () => runAct(nixie, 'memory.pin', { ...reference, isPinned: false }))
        .with('retire', () => runAct(nixie, 'memory.retire', reference))
        .with('restore', () => runAct(nixie, 'memory.restore', reference))
        .with('forget', () => runAct(nixie, 'memory.forget', reference))
        .exhaustive();
    },
    onSuccess: (_result, change) => {
      if (change === 'forget') {
        props.onForgotten();
      }

      props.onClosed();
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildActKey('memory.recall') }),
        queryClient.invalidateQueries({ queryKey: buildActKey('memory.notices') }),
      ]),
  });

  return (
    <div aria-label={confirmLabels[props.change]} className={pageStyles.confirmation} role="group">
      <span>
        {questions[props.change]} It applies to version {props.version}.
      </span>
      <button
        disabled={write.isPending}
        onClick={() => {
          write.mutate(props.change);
        }}
        type="button"
      >
        {confirmLabels[props.change]}
      </button>
      <button disabled={write.isPending} onClick={props.onClosed} type="button">
        Keep it as it is
      </button>
      {write.isError ? (
        <p role="alert">The change did not finish. {describeCallError(write.error)}</p>
      ) : null}
    </div>
  );
}

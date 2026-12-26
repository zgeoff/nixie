import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MAX_FORGOTTEN, MAX_MOVED } from './constants.ts';
import { MemoryTargetFields } from './memory-target-fields.tsx';
import type { MemoryTarget } from './memory-target-fields.tsx';
import { runEach } from './run-each.ts';
import type { FailedRow } from './run-each.ts';
import type { MemoryRow, MemorySubject } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

type BulkChange = 'move' | 'retire' | 'restore' | 'forget';

export interface MemoryBulkActionsProps {
  // the ticked rows
  readonly rows: readonly MemoryRow[];
  readonly onDone: (change: BulkChange) => void;
}

interface PickedRows {
  readonly rows: readonly MemoryRow[];
  readonly active: readonly MemoryRow[];
  readonly retired: readonly MemoryRow[];
}

interface OpenedChange {
  readonly change: BulkChange;
  readonly picked: PickedRows;
}

const labels = { move: 'Move', retire: 'Retire', restore: 'Restore', forget: 'Forget' } as const;

// The changes of the ticked items. A move and a forget are all or nothing, and the others go item by
// item.
export function MemoryBulkActions(props: MemoryBulkActionsProps): ReactNode {
  // the change the user opened, with the rows as they were then, so a read that lands while the
  // confirmation is open can't move the change onto a version the user never saw
  const [opened, setOpened] = useState<OpenedChange | null>(null);
  const picked = opened?.picked ?? collectPicked(props.rows);
  const rows = picked.rows;
  const active = picked.active;
  const retired = picked.retired;
  const [target, setTarget] = useState<MemoryTarget>({ topic: '', subject: null });
  const [failed, setFailed] = useState<readonly FailedRow<MemoryRow>[]>([]);
  const isCatchingUp = useCatchingUp('memory.recall');
  const refresh = useRefreshMemory();
  const move = usePress('memory.move-topic', rows);
  const retire = usePress('memory.retire', rows);
  const restore = usePress('memory.restore', rows);
  const forget = usePress('memory.forget', rows);
  const topic = target.topic;
  const subject = target.subject;
  const tooMany = opened === null ? null : describeTooMany(opened);
  const isTargetMissing = opened?.change === 'move' && (topic.trim() === '' || subject === null);

  const change = useMutation({
    mutationFn: (next: BulkChange): Promise<readonly FailedRow<MemoryRow>[]> =>
      match(next)
        .with('move', async () => {
          invariant(subject !== null, 'the button waits for whose the items are');

          await runOperation(move, {
            items: rows.map((row) => row.itemID),
            to: { topic, subject },
          });

          return [];
        })
        .with('retire', () => runEach(active, (row) => runOperation(retire, toReference(row))))
        .with('restore', () => runEach(retired, (row) => runOperation(restore, toReference(row))))
        .with('forget', async () => {
          await runOperation(forget, {
            items: rows.flatMap((row) =>
              row.held === null ? [] : [{ itemID: row.itemID, ...row.held }],
            ),
          });

          return [];
        })
        .exhaustive(),
    onSuccess: (left, done) => {
      setFailed(left);
      setOpened(null);

      if (left.length === 0) {
        props.onDone(done);
      }
    },
    onSettled: refresh,
  });

  const changes: readonly BulkChange[] = [
    'move',
    ...(active.length === 0 ? [] : (['retire'] as const)),
    ...(retired.length === 0 ? [] : (['restore'] as const)),
    'forget',
  ];

  return (
    <div aria-label="Change the picked items" className={pageStyles.stack} role="group">
      <p>{formatCount(rows.length)} picked</p>
      {opened === null ? (
        <div className={pageStyles.actions}>
          {changes.map((next) => (
            <button
              className={pageStyles.button}
              disabled={isCatchingUp}
              key={next}
              onClick={() => {
                setFailed([]);
                setTarget({ topic: '', subject: pickSubject(rows) });
                setOpened({ change: next, picked: collectPicked(props.rows) });
              }}
              type="button"
            >
              {labels[next]}
            </button>
          ))}
        </div>
      ) : (
        <div className={pageStyles.confirmation}>
          <span>{describeChange(opened.change, picked)}</span>
          {opened.change === 'move' ? (
            <MemoryTargetFields onChange={setTarget} target={target} />
          ) : null}
          {tooMany === null ? null : <span role="alert">{tooMany}</span>}
          <button
            disabled={isCatchingUp || change.isPending || isTargetMissing || tooMany !== null}
            onClick={() => {
              change.mutate(opened.change);
            }}
            type="button"
          >
            {opened.change === 'forget' ? 'Forget for good' : `${labels[opened.change]} them`}
          </button>
          <button
            disabled={change.isPending}
            onClick={() => {
              setOpened(null);
            }}
            type="button"
          >
            Keep them as they are
          </button>
        </div>
      )}
      {[move, retire, restore, forget].map((press) => (
        <PressWait key={press.name} press={press} />
      ))}
      {change.isError ? (
        <p role="alert">{describePressError('Nothing changed.', change.error)}</p>
      ) : null}
      {failed.length === 0 ? null : (
        <div role="alert">
          <p>{formatCount(failed.length)} did not change. The rest did.</p>
          <ul>
            {failed.map((one) => (
              <li key={one.row.itemID}>
                {one.row.shortID}: {describeRequestError(one.error)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function collectPicked(rows: readonly MemoryRow[]): PickedRows {
  return {
    rows,
    active: rows.filter((row) => row.held?.state === 'active'),
    retired: rows.filter((row) => row.held?.state === 'retired'),
  };
}

function describeTooMany(opened: OpenedChange): string | null {
  const count = opened.picked.rows.length;

  if (opened.change === 'move' && count > MAX_MOVED) {
    return `One move takes ${String(MAX_MOVED)} items at most. Untick some.`;
  }

  return opened.change === 'forget' && count > MAX_FORGOTTEN
    ? `One forget takes ${String(MAX_FORGOTTEN)} items at most. Untick some.`
    : null;
}

function toReference(row: MemoryRow): { readonly itemID: string; readonly version: number } {
  return { itemID: row.itemID, version: row.held?.version ?? 0 };
}

function formatCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'item' : 'items'}`;
}

// Whose the items are, or null when they are not all the same.
function pickSubject(rows: readonly MemoryRow[]): MemorySubject | null {
  const [first, ...rest] = new Set(rows.map((row) => row.subject));

  return rest.length === 0 ? (first ?? null) : null;
}

function describeChange(change: BulkChange, picked: PickedRows): string {
  return match(change)
    .with('move', () => `Move ${formatCount(picked.rows.length)} to this topic:`)
    .with(
      'retire',
      () =>
        `Retire ${formatCount(picked.active.length)}? Recalls stop finding them, and you can restore them.`,
    )
    .with(
      'restore',
      () => `Restore ${formatCount(picked.retired.length)}? Recalls find them again.`,
    )
    .with(
      'forget',
      () =>
        `Forget ${formatCount(picked.rows.length)} for good? You cannot undo it. Copies in messages, replies, notes and summaries stay. ${BACKUPS_KEEP_FORGOTTEN_TEXT} ${PROVIDER_KEEPS_FORGOTTEN_TEXT}`,
    )
    .exhaustive();
}

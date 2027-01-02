import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SelectionBar } from '../../system/design/selection-bar/selection-bar.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MAX_MARKED, MAX_MOVED, MEMORY_FORGET_KEY } from './constants.ts';
import { ForgettingLine } from './forgetting-line.tsx';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatForgetStop } from './format-forget-stop.ts';
import { MemoryTargetFields } from './memory-target-fields.tsx';
import type { MemoryTarget } from './memory-target-fields.tsx';
import { runEach } from './run-each.ts';
import type { FailedRow } from './run-each.ts';
import type { MemoryRow, MemorySubject } from './types.ts';
import { useLeaveSignal } from './use-leave-signal.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

type BulkChange = 'move' | 'retire' | 'restore' | 'mark' | 'unmark' | 'forget';

export interface MemoryBulkActionsProps {
  // the ticked rows that the list still shows
  readonly rows: readonly MemoryRow[];
  readonly onDone: (change: BulkChange) => void;
  readonly onClear: () => void;
}

interface PickedRows {
  readonly rows: readonly MemoryRow[];
  readonly active: readonly MemoryRow[];
  readonly retired: readonly MemoryRow[];
  readonly system: readonly MemoryRow[];
  readonly agentLevel: readonly MemoryRow[];
}

interface OpenedChange {
  readonly change: BulkChange;
  readonly picked: PickedRows;
}

interface EndedChange {
  readonly change: BulkChange;
  readonly failed: readonly FailedRow<MemoryRow>[];

  // how many items the change was for
  readonly picked: number;
}

const labels = {
  move: 'Move',
  retire: 'Retire',
  restore: 'Restore',
  mark: 'Mark system',
  unmark: 'Make agent level',
  forget: 'Forget',
} as const satisfies Record<BulkChange, string>;

// The changes of the ticked items. A move is all or nothing, and the others go item by item, so
// nixie answers other requests in between.
export function MemoryBulkActions(props: MemoryBulkActionsProps): ReactNode {
  // the change the user opened, with the rows as they were then, so a read that lands while the
  // confirmation is open can't move the change onto a version the user never saw
  const [opened, setOpened] = useState<OpenedChange | null>(null);
  const picked = opened?.picked ?? collectPicked(props.rows);
  const rows = picked.rows;
  const active = picked.active;
  const retired = picked.retired;
  const [target, setTarget] = useState<MemoryTarget>({ topic: '', subject: null });
  const [ended, setEnded] = useState<EndedChange | null>(null);
  const [forgotten, setForgotten] = useState(0);
  const isCatchingUp = useCatchingUp('memory.recall');
  const refresh = useRefreshMemory();
  const pickLeaveSignal = useLeaveSignal();
  const move = usePress('memory.move-topic', rows);
  const retire = usePress('memory.retire', rows);
  const restore = usePress('memory.restore', rows);
  const mark = usePress('memory.mark-system', rows);
  const removed = useContext(ForgottenItemsContext);
  const forget = usePress('memory.forget', rows);
  const topic = target.topic;
  const subject = target.subject;
  const tooMany = opened === null ? null : describeTooMany(opened);
  const isTargetMissing = opened?.change === 'move' && (topic.trim() === '' || subject === null);

  const change = useMutation({
    ...(opened?.change === 'forget' ? { mutationKey: MEMORY_FORGET_KEY } : {}),
    mutationFn: (next: BulkChange): Promise<readonly FailedRow<MemoryRow>[]> =>
      match(next)
        .with('move', async () => {
          invariant(subject !== null, 'the button waits for whose the items are');

          await runOperation(move, {
            items: rows.map((row) => row.itemID),
            expected: rows.map((row) => {
              invariant(row.held !== null, 'only held items can be selected');

              return { itemID: row.itemID, ...row.held };
            }),
            to: { topic, subject },
          });

          return [];
        })
        .with('retire', () => runEach(active, (row) => runOperation(retire, toReference(row))))
        .with('restore', () => runEach(retired, (row) => runOperation(restore, toReference(row))))

        // all of them change, or none does
        .with('mark', 'unmark', async (marking) => {
          await runOperation(mark, {
            items: rows.map((row) => toReference(row)),
            isSystem: marking === 'mark',
          });

          return [];
        })
        .with('forget', () =>
          runEach(
            rows,
            async (row) => {
              if (row.held !== null) {
                const done = await runOperation(forget, {
                  items: [{ itemID: row.itemID, ...row.held }],
                });

                invariant(done.kind === 'ran', 'a forget sends nothing');

                removed.onForgotten(done.value.itemIDs);
              }
            },
            { isStop: isForgetStop, onDone: setForgotten, signal: pickLeaveSignal() },
          ),
        )
        .exhaustive(),
    onSuccess: (left, done) => {
      setEnded({ change: done, failed: left, picked: rows.length });
      setOpened(null);

      if (left.length === 0) {
        props.onDone(done);
      }
    },
    onSettled: refresh,
  });

  if (props.rows.length === 0 && !change.isPending && ended === null && opened === null) {
    return null;
  }

  const current = new Map(props.rows.map((row) => [row.itemID, row]));

  const missing = rows.some((row) => !current.has(row.itemID));

  const changed =
    opened?.change === 'move' &&
    rows.some((row) => {
      const visible = current.get(row.itemID);

      return (
        visible?.held?.version !== row.held?.version ||
        visible?.held?.state !== row.held?.state ||
        visible?.subject !== row.subject
      );
    });

  const primary: readonly BulkChange[] = [
    'move',
    ...(active.length === 0 ? [] : (['retire'] as const)),
    ...(retired.length === 0 ? [] : (['restore'] as const)),
  ];

  const other: readonly BulkChange[] = [
    ...(picked.agentLevel.length === 0 ? [] : (['mark'] as const)),
    ...(picked.system.length === 0 ? [] : (['unmark'] as const)),
    'forget',
  ];

  const open = (next: BulkChange) => {
    setEnded(null);
    setForgotten(0);
    setTarget({ topic: '', subject: pickSubject(rows) });
    setOpened({ change: next, picked: collectPicked(props.rows) });
  };

  const cancel = () => {
    change.reset();

    setOpened(null);
  };

  const feedback = (
    <>
      {[move, retire, restore, mark, forget].map((press) => (
        <PressWait key={press.name} press={press} />
      ))}
      {change.isError ? (
        <p role="alert">{describePressError('Nothing changed.', change.error)}</p>
      ) : null}
    </>
  );

  return (
    <SelectionBar
      clearLabel="Clear selection"
      onClear={opened === null ? props.onClear : undefined}
      busy={change.isPending}
      title={rows.length === 0 ? 'Selection changed' : `${formatCount(rows.length)} picked`}
    >
      <div aria-label="Change the picked items" className={pageStyles.stack} role="group">
        {rows.length > 0 ? (
          <div className={pageStyles.actions}>
            {primary.map((next) => (
              <Pressable
                kind={next === 'move' ? 'sky' : 'plain'}
                label={labels[next]}
                size="small"
                disabled={isCatchingUp || change.isPending}
                key={next}
                onClick={() => {
                  open(next);
                }}
              />
            ))}
            <ActionMenu
              label="Selection actions"
              items={other.map((next) => ({
                label: labels[next],
                disabled: isCatchingUp || change.isPending,
                onSelect: () => {
                  open(next);
                },
              }))}
            />
          </div>
        ) : null}
        {opened === null ? (
          feedback
        ) : (
          <ConfirmationDialog
            heading={labels[opened.change]}
            onDismiss={change.isPending ? null : cancel}
          >
            {opened.change === 'forget' && change.isPending ? (
              <ForgettingLine forgotten={forgotten} left={rows.length - forgotten} />
            ) : (
              <span>{describeChange(opened.change, picked)}</span>
            )}
            {opened.change === 'move' ? (
              <MemoryTargetFields onChange={setTarget} target={target} />
            ) : null}
            {missing && !change.isPending ? (
              <p role="alert">An item left the list. Cancel and check the selection again.</p>
            ) : null}
            {changed && !missing && !change.isPending ? (
              <>
                <p role="alert">
                  A picked item changed. Review the items above before moving them.
                </p>
                <button
                  type="button"
                  disabled={isCatchingUp}
                  onClick={() => {
                    setOpened({ change: 'move', picked: collectPicked(props.rows) });
                  }}
                >
                  Use current versions
                </button>
              </>
            ) : null}
            {tooMany === null ? null : <span role="alert">{tooMany}</span>}
            <ConfirmButtons
              disabled={
                isCatchingUp ||
                missing ||
                changed ||
                change.isPending ||
                isTargetMissing ||
                tooMany !== null
              }
              pending={change.isPending}
              onConfirm={() => {
                change.mutate(opened.change);
              }}
              onCancel={cancel}
              confirmLabel={describeButton(opened.change)}
              cancelLabel="Keep them as they are"
            />
            {feedback}
          </ConfirmationDialog>
        )}
        {ended === null || ended.failed.length === 0 ? null : (
          <div role="alert">
            <p>{describeLeft(ended)}</p>
            <ul>
              {ended.failed.map((one) => (
                <li key={one.row.itemID}>
                  {one.row.shortID}
                  {one.error === null ? null : `: ${describeRequestError(one.error)}`}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </SelectionBar>
  );
}

function collectPicked(rows: readonly MemoryRow[]): PickedRows {
  return {
    rows,
    active: rows.filter((row) => row.held?.state === 'active'),
    retired: rows.filter((row) => row.held?.state === 'retired'),
    system: rows.filter((row) => row.owned.isSystem),
    agentLevel: rows.filter((row) => !row.owned.isSystem),
  };
}

function describeTooMany(opened: OpenedChange): string | null {
  if (opened.change === 'move' && opened.picked.rows.length > MAX_MOVED) {
    return `One move takes ${String(MAX_MOVED)} items at most. Untick some.`;
  }

  const isMark = opened.change === 'mark' || opened.change === 'unmark';

  return isMark && opened.picked.rows.length > MAX_MARKED
    ? `One mark takes ${String(MAX_MARKED)} items at most. Untick some.`
    : null;
}

function toReference(row: MemoryRow): { readonly itemID: string; readonly version: number } {
  return { itemID: row.itemID, version: row.held?.version ?? 0 };
}

// Whether a failed forget would fail for the next item too. A refusal speaks of its own item, such as
// one that changed since.
function isForgetStop(error: unknown): boolean {
  return !(error instanceof ActionFailureError && error.result.kind === 'refused');
}

// Whose the items are, or null when they are not all the same.
function pickSubject(rows: readonly MemoryRow[]): MemorySubject | null {
  const [first, ...rest] = new Set(rows.map((row) => row.subject));

  return rest.length === 0 ? (first ?? null) : null;
}

function formatCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'item' : 'items'}`;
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
    .with('mark', () => `Mark ${formatCount(picked.rows.length)} system? Every agent sees them.`)
    .with(
      'unmark',
      () =>
        `Make ${formatCount(picked.rows.length)} agent level? Only the agent that made each one sees it.`,
    )
    .with(
      'forget',
      () =>
        `Forget ${formatCount(picked.rows.length)} for good? You cannot undo it. Copies in messages, replies, notes and summaries stay. ${BACKUPS_KEEP_FORGOTTEN_TEXT} ${PROVIDER_KEEPS_FORGOTTEN_TEXT}`,
    )
    .exhaustive();
}

function describeButton(change: BulkChange): string {
  return match(change)
    .with('forget', () => 'Forget for good')
    .with('mark', () => 'Mark them system')
    .with('unmark', () => 'Make them agent level')
    .with('move', 'retire', 'restore', (other) => `${labels[other]} them`)
    .exhaustive();
}

function describeLeft(ended: EndedChange): string {
  const left = ended.failed.length;

  return ended.change === 'forget'
    ? formatForgetStop(
        { forgotten: ended.picked - left, left },
        ended.failed.map((one) => one.error),
      )
    : `${formatCount(left)} did not change. The rest did.`;
}

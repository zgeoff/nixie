import { Notice, Pressable } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  PROVIDER_KEEPS_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { ChangeDialog } from './change-dialog.tsx';
import { MAX_MARKED, MAX_MOVED, MEMORY_FORGET_KEY } from './constants.ts';
import { ForgettingLine } from './forgetting-line.tsx';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatItemCount } from './format-item-count.ts';
import { MemoryTargetFields } from './memory-target-fields.tsx';
import type { MemoryTarget } from './memory-target-fields.tsx';
import { runEach } from './run-each.ts';
import type { FailedRow } from './run-each.ts';
import type { BulkChange, MemoryRow, MemorySubject, PickedRows } from './types.ts';
import { useLeaveSignal } from './use-leave-signal.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

interface MemoryBulkDialogProps {
  readonly change: BulkChange;

  // the items as they were when the change opened
  readonly picked: PickedRows;

  // the same items as the list shows them now
  readonly current: readonly MemoryRow[];
  readonly onClose: () => void;
  readonly onEnded: (failed: readonly FailedRow<MemoryRow>[]) => void;

  // takes the items as they are now, once the user has seen that one changed
  readonly onReview: () => void;
}

// Asks before one change of the ticked items. A move is all or nothing, and the others go item by
// item, so nixie answers other requests in between.
export function MemoryBulkDialog(props: MemoryBulkDialogProps): ReactNode {
  const picked = props.picked;
  const rows = picked.rows;

  const [target, setTarget] = useState<MemoryTarget>(() => ({
    topic: '',
    subject: pickSubject(rows),
  }));

  const [forgotten, setForgotten] = useState(0);
  const isCatchingUp = useCatchingUp('memory.recall');
  const refresh = useRefreshMemory();
  const pickLeaveSignal = useLeaveSignal();
  const move = usePress('memory.move-topic', rows);
  const retire = usePress('memory.retire', rows);
  const restore = usePress('memory.restore', rows);
  const mark = usePress('memory.mark-system', rows);
  const forget = usePress('memory.forget', rows);
  const presses = [move, retire, restore, mark, forget];
  const removed = useContext(ForgottenItemsContext);
  const topic = target.topic;
  const subject = target.subject;
  const isMove = props.change === 'move';
  const isForget = props.change === 'forget';

  const write = useMutation({
    ...(isForget ? { mutationKey: MEMORY_FORGET_KEY } : {}),
    mutationFn: (): Promise<readonly FailedRow<MemoryRow>[]> =>
      match(props.change)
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
        .with('retire', () =>
          runEach(picked.active, (row) => runOperation(retire, toReference(row))),
        )
        .with('restore', () =>
          runEach(picked.retired, (row) => runOperation(restore, toReference(row))),
        )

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
    onSuccess: props.onEnded,
    onSettled: refresh,
  });

  const question = describeChange(props.change, picked);
  const tooMany = describeTooMany(props.change, rows.length);
  const standing = write.isPending ? null : pickStanding(rows, props.current);
  const isMissing = standing === 'missing';
  const isChanged = isMove && standing === 'changed';

  return (
    <ChangeDialog
      cancelLabel="Keep them as they are"
      change={props.change}
      confirmLabel={question.confirm}
      heading={question.heading}
      isDisabled={
        isCatchingUp ||
        isMissing ||
        isChanged ||
        write.isPending ||
        tooMany !== null ||
        (isMove && (topic.trim() === '' || subject === null))
      }
      isPending={write.isPending && presses.every((press) => press.openSheet === null)}
      onCancel={props.onClose}
      onConfirm={() => {
        write.mutate();
      }}
      status={
        <>
          {presses.map((press) => (
            <PressWait key={press.name} press={press} />
          ))}
          <PressError error={write.error}>Nothing changed.</PressError>
        </>
      }
    >
      {isForget && write.isPending ? (
        <ForgettingLine forgotten={forgotten} left={rows.length - forgotten} />
      ) : (
        <p>{question.consequence}</p>
      )}
      {isMove ? <MemoryTargetFields onChange={setTarget} target={target} /> : null}
      {isMissing ? (
        <Notice tone="yellow">
          <p role="alert">An item left the list. Cancel and check the selection again.</p>
        </Notice>
      ) : null}
      {isChanged ? (
        <Notice
          action={
            <Pressable
              disabled={isCatchingUp}
              kind="plain"
              label="Use current versions"
              onClick={props.onReview}
              size="small"
            />
          }
          tone="yellow"
        >
          <p role="alert">A picked item changed. Review the list before you move them.</p>
        </Notice>
      ) : null}
      {tooMany === null ? null : (
        <Notice tone="yellow">
          <p role="alert">{tooMany}</p>
        </Notice>
      )}
    </ChangeDialog>
  );
}

// Whose the items are, or null when they are not all the same.
function pickSubject(rows: readonly MemoryRow[]): MemorySubject | null {
  const [first, ...rest] = new Set(rows.map((row) => row.subject));

  return rest.length === 0 ? (first ?? null) : null;
}

function toReference(row: MemoryRow): { readonly itemID: string; readonly version: number } {
  return { itemID: row.itemID, version: row.held?.version ?? 0 };
}

// Whether a failed forget would fail for the next item too. A refusal speaks of its own item, such as
// one that changed since.
function isForgetStop(error: unknown): boolean {
  return !(error instanceof ActionFailureError && error.result.kind === 'refused');
}

interface Question {
  readonly heading: string;
  readonly consequence: string;
  readonly confirm: string;
}

function describeChange(change: BulkChange, picked: PickedRows): Question {
  const all = formatItemCount(picked.rows.length);

  return match(change)
    .with('move', () => ({
      heading: `Move ${all}`,
      consequence: 'Choose the topic to file them under.',
      confirm: 'Move them',
    }))
    .with('retire', () => ({
      heading: `Retire ${formatItemCount(picked.active.length)}?`,
      consequence: 'Recalls stop finding them, and you can restore them.',
      confirm: 'Retire them',
    }))
    .with('restore', () => ({
      heading: `Restore ${formatItemCount(picked.retired.length)}?`,
      consequence: 'Recalls find them again.',
      confirm: 'Restore them',
    }))
    .with('mark', () => ({
      heading: `Mark ${all} system?`,
      consequence: 'Every agent sees them.',
      confirm: 'Mark them system',
    }))
    .with('unmark', () => ({
      heading: `Make ${all} agent level?`,
      consequence: 'Only the agent that made each one sees it.',
      confirm: 'Make them agent level',
    }))
    .with('forget', () => ({
      heading: `Forget ${all} for good?`,
      consequence: `You cannot undo it. Copies in messages, replies, notes and summaries stay. ${BACKUPS_KEEP_FORGOTTEN_TEXT} ${PROVIDER_KEEPS_FORGOTTEN_TEXT}`,
      confirm: 'Forget for good',
    }))
    .exhaustive();
}

function describeTooMany(change: BulkChange, count: number): string | null {
  if (change === 'move' && count > MAX_MOVED) {
    return `One move takes ${String(MAX_MOVED)} items at most. Untick some.`;
  }

  return (change === 'mark' || change === 'unmark') && count > MAX_MARKED
    ? `One mark takes ${String(MAX_MARKED)} items at most. Untick some.`
    : null;
}

// How the list holds the picked items now: as they were, changed, or with one missing.
function pickStanding(
  rows: readonly MemoryRow[],
  current: readonly MemoryRow[],
): 'changed' | 'missing' | 'same' {
  const shown = new Map(current.map((row) => [row.itemID, row]));

  if (rows.some((row) => !shown.has(row.itemID))) {
    return 'missing';
  }

  return rows.some((row) => {
    const now = shown.get(row.itemID);

    return (
      now?.held?.version !== row.held?.version ||
      now?.held?.state !== row.held?.state ||
      now?.subject !== row.subject
    );
  })
    ? 'changed'
    : 'same';
}

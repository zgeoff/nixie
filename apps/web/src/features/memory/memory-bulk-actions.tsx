import {
  ActionMenu,
  Inline,
  List,
  Notice,
  Pressable,
  Row,
  SelectionBar,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { formatForgetStop } from './format-forget-stop.ts';
import { formatItemCount } from './format-item-count.ts';
import { MemoryBulkDialog } from './memory-bulk-dialog.tsx';
import type { FailedRow } from './run-each.ts';
import type { BulkChange, MemoryRow, PickedRows } from './types.ts';

export interface MemoryBulkActionsProps {
  // the ticked rows that the list still shows
  readonly rows: readonly MemoryRow[];
  readonly onDone: (change: BulkChange) => void;
  readonly onClear: () => void;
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

// The changes of the ticked items, and the items that the last change left.
export function MemoryBulkActions(props: MemoryBulkActionsProps): ReactNode {
  // the change the user opened, with the rows as they were then, so a read that lands while the
  // confirmation is open can't move the change onto a version the user never saw
  const [opened, setOpened] = useState<OpenedChange | null>(null);
  const picked = opened?.picked ?? collectPicked(props.rows);
  const count = picked.rows.length;
  const [ended, setEnded] = useState<EndedChange | null>(null);
  const isCatchingUp = useCatchingUp('memory.recall');

  if (count === 0 && ended === null) {
    return null;
  }

  const primary: readonly BulkChange[] = [
    'move',
    ...(picked.active.length === 0 ? [] : (['retire'] as const)),
    ...(picked.retired.length === 0 ? [] : (['restore'] as const)),
  ];

  const other: readonly BulkChange[] = [
    ...(picked.agentLevel.length === 0 ? [] : (['mark'] as const)),
    ...(picked.system.length === 0 ? [] : (['unmark'] as const)),
    'forget',
  ];

  const open = (change: BulkChange) => {
    setEnded(null);
    setOpened({ change, picked: collectPicked(props.rows) });
  };

  return (
    <SelectionBar
      clearLabel="Clear selection"
      onClear={props.onClear}
      title={count === 0 ? 'Selection changed' : `${formatItemCount(count)} picked`}
    >
      {count === 0 ? null : (
        <Inline aria-label="Change the picked items" role="group">
          {primary.map((change) => (
            <Pressable
              disabled={isCatchingUp}
              key={change}
              kind={change === 'move' ? 'sky' : 'plain'}
              label={labels[change]}
              onClick={() => {
                open(change);
              }}
              size="small"
            />
          ))}
          <ActionMenu
            items={other.map((change) => ({
              label: labels[change],
              disabled: isCatchingUp,
              onSelect: () => {
                open(change);
              },
            }))}
            label="Selection actions"
          />
        </Inline>
      )}
      {opened === null ? null : (
        <MemoryBulkDialog
          change={opened.change}
          current={props.rows}
          onClose={() => {
            setOpened(null);
          }}
          onEnded={(failed) => {
            setEnded({ change: opened.change, failed, picked: count });
            setOpened(null);

            if (failed.length === 0) {
              props.onDone(opened.change);
            }
          }}
          onReview={() => {
            setOpened({ change: opened.change, picked: collectPicked(props.rows) });
          }}
          picked={picked}
        />
      )}
      {ended === null || ended.failed.length === 0 ? null : (
        <Notice tone="yellow">
          <div role="alert">
            <p>{describeLeft(ended)}</p>
            <List aria-label="Items that did not change" density="compact">
              {ended.failed.map((one) => (
                <Row
                  facts={one.error === null ? null : describeRequestError(one.error)}
                  key={one.row.itemID}
                  title={one.row.title}
                />
              ))}
            </List>
          </div>
        </Notice>
      )}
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

function describeLeft(ended: EndedChange): string {
  const left = ended.failed.length;

  return ended.change === 'forget'
    ? formatForgetStop(
        { forgotten: ended.picked - left, left },
        ended.failed.map((one) => one.error),
      )
    : `${formatItemCount(left)} did not change. The rest did.`;
}

import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { ChangeNotice } from '../../system/timeline/change-notice.tsx';
import { formatMoveSummary, formatNoticeSummary } from './format-notice-summary.ts';
import type { NoticeStatus } from './pick-notice-status.ts';
import { pickNoticeStatus } from './pick-notice-status.ts';
import type { ItemNotice, MemoryNotice as MemoryNoticeData, MovedNotice } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

export interface MemoryNoticeProps {
  readonly notices: readonly MemoryNoticeData[];
}

const entries = css({
  '& > li + li': {
    borderTopWidth: '1px',
    borderColor: 'border.hairline',
    paddingTop: '12px',
    marginTop: '6px',
  },
});

// One line under a turn for the memory changes nixie made in it, which opens to undo each one.
export function MemoryNotice(props: MemoryNoticeProps): ReactNode {
  const summary = formatNoticeSummary(props.notices);

  return (
    <ChangeNotice aria-label={summary} summary={summary} tone="yellow">
      <MemoryEntries notices={props.notices} />
    </ChangeNotice>
  );
}

export function MemoryEntries(props: MemoryNoticeProps): ReactNode {
  return (
    <ul aria-label="Memory changes" className={entries}>
      {props.notices.map((notice) =>
        notice.change === 'moved' ? (
          <MoveEntry key={notice.noticeID} notice={notice} />
        ) : (
          <ItemEntry key={notice.noticeID} notice={notice} />
        ),
      )}
    </ul>
  );
}

interface MoveEntryProps {
  readonly notice: MovedNotice;
}

const entryText = css({ color: 'text', textStyle: 'listWords', whiteSpace: 'pre-wrap' });

// A move has no undo, because it changes no words: moving the items again puts them back.
function MoveEntry(props: MoveEntryProps): ReactNode {
  const summary = formatMoveSummary(props.notice);

  return (
    <li aria-label={summary}>
      <p className={entryText}>{summary}</p>
    </li>
  );
}

interface ItemEntryProps {
  readonly notice: ItemNotice;
}

const statusLabels: Readonly<Record<Exclude<NoticeStatus, 'open'>, string>> = {
  undone: 'Undone',
  retired: 'Retired',
  changed: 'Changed since',
  gone: 'Forgotten',
};

const controls = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  columnGap: '24px',
  minHeight: '44px',
});

function ItemEntry(props: ItemEntryProps): ReactNode {
  const notice = props.notice;
  const status = pickNoticeStatus(notice);

  return (
    <li aria-label={notice.shortID}>
      {notice.text === null ? null : <p className={entryText}>{notice.text}</p>}
      {notice.untilMs === null ? null : (
        <p>
          True until <ShownTime atMs={notice.untilMs} />
        </p>
      )}
      <div className={controls}>
        {status === 'open' ? <EntryChanges notice={notice} /> : <p>{statusLabels[status]}</p>}
        {status === 'gone' ? null : (
          <Link search={{ item: notice.itemID }} to="/memory">
            Open in memory
          </Link>
        )}
      </div>
    </li>
  );
}

type EntryChange = 'undo' | 'retire';

const changeLabels = { undo: 'Undo', retire: 'Retire' };

interface EntryChangesProps {
  readonly notice: ItemNotice;
}

function EntryChanges(props: EntryChangesProps): ReactNode {
  const notice = props.notice;
  const undo = usePress('memory.undo', notice);
  const retire = usePress('memory.retire', notice);
  const refresh = useRefreshMemory();

  const change = useMutation({
    mutationFn: (picked: EntryChange) =>
      match(picked)
        .with('undo', () => runOperation(undo, { notice: notice.noticeID }))
        .with('retire', () =>
          runOperation(retire, { itemID: notice.itemID, version: notice.version }),
        )
        .exhaustive(),
    onSettled: refresh,
  });

  // An item the change retired, or one retired since, has nothing left to retire.
  const changes: readonly EntryChange[] =
    notice.change === 'retired' || notice.state !== 'active' ? ['undo'] : ['undo', 'retire'];

  return (
    <>
      <div className={controls}>
        {changes.map((picked) => (
          <TextAction
            disabled={change.isPending}
            key={picked}
            onClick={() => {
              change.mutate(picked);
            }}
            size="detail"
          >
            {changeLabels[picked]}
          </TextAction>
        ))}
      </div>
      <PressWait press={undo} />
      <PressWait press={retire} />
      {change.isError ? <p role="alert">{describeRefusal(change.error)}</p> : null}
    </>
  );
}

const refusals: Readonly<Record<string, string>> = {
  'not-found': 'Nothing changed: this item is gone.',
  stale: 'Nothing changed: this item changed after the notice.',
  'not-active': 'Nothing changed: this item moved to another state after the notice.',
  'not-retired': 'Nothing changed: this item moved to another state after the notice.',
};

function describeRefusal(error: unknown): string {
  const kind = readRefusalKind(error);
  const refusal = kind === null ? undefined : refusals[kind];

  return refusal ?? describePressError('The change did not finish.', error);
}

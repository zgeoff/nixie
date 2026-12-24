import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatMoveSummary, formatNoticeSummary } from './format-notice-summary.ts';
import type { NoticeStatus } from './pick-notice-status.ts';
import { pickMoveStatus, pickNoticeStatus } from './pick-notice-status.ts';
import type { ItemNotice, MemoryNotice as MemoryNoticeData, MovedNotice } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

export interface MemoryNoticeProps {
  readonly notices: readonly MemoryNoticeData[];
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });
const entries = css({ display: 'flex', flexDirection: 'column', gap: '2', marginTop: '2' });
const toggle = css({ color: 'link', textDecoration: 'underline' });

// One line under a turn for the memory changes nixie made in it, which opens to undo each one.
export function MemoryNotice(props: MemoryNoticeProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const summary = formatNoticeSummary(props.notices);

  return (
    <li aria-label={summary} className={quiet}>
      <span>{summary}</span>
      {' · '}
      <button
        aria-expanded={isOpen}
        className={toggle}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {isOpen ? 'Hide' : 'View'}
      </button>
      {isOpen ? (
        <ul aria-label="Memory changes" className={entries}>
          {props.notices.map((notice) =>
            notice.change === 'moved' ? (
              <MoveEntry key={notice.noticeID} notice={notice} />
            ) : (
              <ItemEntry key={notice.noticeID} notice={notice} />
            ),
          )}
        </ul>
      ) : null}
    </li>
  );
}

interface MoveEntryProps {
  readonly notice: MovedNotice;
}

const entryText = css({ color: 'text', whiteSpace: 'pre-wrap' });

const statusLabels: Readonly<Record<Exclude<NoticeStatus, 'open'>, string>> = {
  undone: 'Undone',
  retired: 'Retired',
  changed: 'Changed since',
  gone: 'Forgotten',
};

function MoveEntry(props: MoveEntryProps): ReactNode {
  const notice = props.notice;
  const status = pickMoveStatus(notice);
  const undo = usePress('memory.undo', notice);
  const refresh = useRefreshMemory();
  const [left, setLeft] = useState(0);

  const change = useMutation({
    mutationFn: () => runOperation(undo, { notice: notice.noticeID }),
    onSuccess: (done) => {
      if (done.kind === 'ran' && done.value.kind === 'moved-back') {
        setLeft(done.value.left);
      }
    },
    onSettled: refresh,
  });

  return (
    <li aria-label={formatMoveSummary(notice)}>
      <p className={entryText}>{formatMoveSummary(notice)}</p>
      {status === 'open' ? (
        <button
          disabled={change.isPending}
          onClick={() => {
            change.mutate();
          }}
          type="button"
        >
          Undo
        </button>
      ) : (
        <p>{statusLabels[status]}</p>
      )}
      <PressWait press={undo} />
      {left === 0 ? null : (
        <p role="status">{left} changed since, so nixie left them where they are.</p>
      )}
      {change.isError ? <p role="alert">{describeRefusal(change.error)}</p> : null}
    </li>
  );
}

const refusals: Readonly<Record<string, string>> = {
  'not-found': 'Nothing changed: this item is gone.',
  stale: 'Nothing changed: this item changed after the notice.',
  'stale-items': 'Nothing changed: every item it moved changed after the notice.',
  'not-active': 'Nothing changed: this item moved to another state after the notice.',
  'not-retired': 'Nothing changed: this item moved to another state after the notice.',
  'pinned-full': 'Nothing changed: the pinned space has no room for the text this brings back.',
};

function describeRefusal(error: unknown): string {
  const kind = readRefusalKind(error);
  const refusal = kind === null ? undefined : refusals[kind];

  return refusal ?? describePressError('The change did not finish.', error);
}

interface ItemEntryProps {
  readonly notice: ItemNotice;
}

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
      {status === 'open' ? <EntryChanges notice={notice} /> : <p>{statusLabels[status]}</p>}
      {status === 'gone' ? null : (
        <Link className={toggle} search={{ item: notice.itemID }} to="/memory">
          Open in memory
        </Link>
      )}
    </li>
  );
}

type EntryChange = 'undo' | 'retire';

const changeLabels = { undo: 'Undo', retire: 'Retire' };
const controls = css({ display: 'flex', flexWrap: 'wrap', gap: '2', marginTop: '1' });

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
          <button
            disabled={change.isPending}
            key={picked}
            onClick={() => {
              change.mutate(picked);
            }}
            type="button"
          >
            {changeLabels[picked]}
          </button>
        ))}
      </div>
      <PressWait press={undo} />
      <PressWait press={retire} />
      {change.isError ? <p role="alert">{describeRefusal(change.error)}</p> : null}
    </>
  );
}

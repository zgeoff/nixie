import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalCode } from '../../system/act/read-refusal-code.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { formatNoticeSummary } from './format-notice-summary.ts';
import type { NoticeStatus } from './pick-notice-status.ts';
import { pickNoticeStatus } from './pick-notice-status.ts';
import type { MemoryNotice as MemoryNoticeData } from './types.ts';

export interface MemoryNoticeProps {
  readonly notices: readonly MemoryNoticeData[];
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });
const entries = css({ display: 'flex', flexDirection: 'column', gap: '2', marginTop: '2' });
const toggle = css({ color: 'link', textDecoration: 'underline' });

// One line under a turn for the memory changes nixie made in it, which opens to undo each one, as
// v1 showed them.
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
          {props.notices.map((notice) => (
            <NoticeEntry key={notice.noticeID} notice={notice} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

interface NoticeEntryProps {
  readonly notice: MemoryNoticeData;
}

const entryText = css({ color: 'text', whiteSpace: 'pre-wrap' });

const statusLabels: Readonly<Record<Exclude<NoticeStatus, 'open'>, string>> = {
  undone: 'Undone',
  retired: 'Retired',
  changed: 'Changed since',
  gone: 'Forgotten',
};

function NoticeEntry(props: NoticeEntryProps): ReactNode {
  const notice = props.notice;
  const status = pickNoticeStatus(notice);

  return (
    <li aria-label={notice.shortID}>
      {notice.text === null ? null : <p className={entryText}>{notice.text}</p>}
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
  readonly notice: MemoryNoticeData;
}

function EntryChanges(props: EntryChangesProps): ReactNode {
  const notice = props.notice;
  const undo = usePress('memory.undo', notice);
  const retire = usePress('memory.retire', notice);
  const queryClient = useQueryClient();

  const change = useMutation({
    mutationFn: (picked: EntryChange) =>
      match(picked)
        .with('undo', () => runOperation(undo, { notice: notice.noticeID }))
        .with('retire', () =>
          runOperation(retire, { item: notice.itemID, version: notice.version }),
        )
        .exhaustive(),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('memory.notices') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('memory.recall') }),
      ]),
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
      <PressWait state={undo.state} />
      <PressWait state={retire.state} />
      {change.isError ? <p role="alert">{describeRefusal(change.error)}</p> : null}
    </>
  );
}

const refusals: Readonly<Record<string, string>> = {
  NOT_FOUND: 'Nothing changed: this item is gone.',
  STALE_VERSION: 'Nothing changed: this item changed after the notice.',
  NOT_ACTIVE: 'Nothing changed: this item moved to another state after the notice.',
  NOT_RETIRED: 'Nothing changed: this item moved to another state after the notice.',
  PINNED_CORE_FULL: 'Nothing changed: the pinned core has no room for the text this brings back.',
};

function describeRefusal(error: unknown): string {
  const code = readRefusalCode(error);
  const refusal = code === null ? undefined : refusals[code];

  return refusal ?? describePressError('The change did not finish.', error);
}

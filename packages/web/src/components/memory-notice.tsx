import { ORPCError } from '@orpc/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { describeCallError } from '../errors/describe-call-error.ts';
import { formatNoticeSummary } from '../notice/format-notice-summary.ts';
import type { NoticeStatus } from '../notice/pick-notice-status.ts';
import { pickNoticeStatus } from '../notice/pick-notice-status.ts';
import { css } from '../styled-system/css';
import type { MemoryNotice as MemoryNoticeData } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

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
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const notice = props.notice;

  const change = useMutation({
    mutationFn: (picked: EntryChange) =>
      match(picked)
        .with('undo', () => nixie.client.memory.undo({ notice: notice.noticeID }))
        .with('retire', () =>
          nixie.client.memory.retire({ item: notice.itemID, version: notice.version }),
        )
        .exhaustive(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.memory.key() }),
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
      {change.isError ? <p role="alert">{describeRefusal(change.error)}</p> : null}
    </>
  );
}

const refusals: Readonly<Record<string, string>> = {
  NOT_FOUND: 'Nothing changed: this item is gone.',
  STALE_VERSION: 'Nothing changed: this item changed after the notice.',
  WRONG_STATE: 'Nothing changed: this item moved to another state after the notice.',
  PINNED_CORE_FULL: 'Nothing changed: the pinned core has no room for the text this brings back.',
};

function describeRefusal(error: unknown): string {
  const refusal = error instanceof ORPCError ? refusals[String(error.code)] : undefined;

  return refusal ?? `The change did not finish. ${describeCallError(error)}`;
}

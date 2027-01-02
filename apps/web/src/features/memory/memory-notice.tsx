import { Badge, List, Row, TextAction } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { ChangeNotice } from '../../system/timeline/change-notice.tsx';
import { formatMoveSummary, formatNoticeSummary } from './format-notice-summary.ts';
import type { NoticeStatus } from './pick-notice-status.ts';
import { pickNoticeStatus } from './pick-notice-status.ts';
import type { ItemNotice, MemoryNotice as MemoryNoticeData } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

export interface MemoryNoticeProps {
  readonly notices: readonly MemoryNoticeData[];
}

// One line under a turn for the memory changes nixie made in it, which opens to undo each one.
export function MemoryNotice(props: MemoryNoticeProps): ReactNode {
  const summary = formatNoticeSummary(props.notices);

  return (
    <ChangeNotice aria-label={summary} summary={summary} tone="sky">
      <MemoryEntries notices={props.notices} />
    </ChangeNotice>
  );
}

// A move has no undo, because it changes no words: moving the items again puts them back.
export function MemoryEntries(props: MemoryNoticeProps): ReactNode {
  return (
    <List aria-label="Memory changes" density="compact">
      {props.notices.map((notice) =>
        notice.change === 'moved' ? (
          <Row
            aria-label={formatMoveSummary(notice)}
            key={notice.noticeID}
            title={formatMoveSummary(notice)}
          />
        ) : (
          <ItemEntry key={notice.noticeID} notice={notice} />
        ),
      )}
    </List>
  );
}

interface ItemEntryProps {
  readonly notice: ItemNotice;
}

const statusLabels: Readonly<Record<Exclude<NoticeStatus, 'gone' | 'open'>, string>> = {
  undone: 'Undone',
  retired: 'Retired',
  changed: 'Changed since',
};

type EntryChange = 'undo' | 'retire';

const changeLabels = { undo: 'Undo', retire: 'Retire' };

function ItemEntry(props: ItemEntryProps): ReactNode {
  const notice = props.notice;
  const status = pickNoticeStatus(notice);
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

  if (status === 'gone') {
    return <Row aria-label={notice.shortID} title="Forgotten" />;
  }

  // An item the change retired, or one retired since, has nothing left to retire.
  const changes: readonly EntryChange[] =
    notice.change === 'retired' || notice.state !== 'active' ? ['undo'] : ['undo', 'retire'];

  return (
    <Row
      aria-label={notice.shortID}
      end={
        <>
          {status === 'open'
            ? changes.map((picked) => (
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
              ))
            : null}
          <InlineLink search={{ item: notice.itemID }} to="/memory">
            Open in memory
          </InlineLink>
        </>
      }
      facts={
        notice.untilMs === null ? null : (
          <>
            True until <ShownTime atMs={notice.untilMs} />
          </>
        )
      }
      mark={status === 'open' ? null : <Badge tone="plain">{statusLabels[status]}</Badge>}
      title={notice.text}
    >
      {status === 'open' ? (
        <>
          <PressWait press={undo} />
          <PressWait press={retire} />
          {change.isError ? <p role="alert">{describeRefusal(change.error)}</p> : null}
        </>
      ) : null}
    </Row>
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

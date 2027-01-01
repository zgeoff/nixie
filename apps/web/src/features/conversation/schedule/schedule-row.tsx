import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ScheduleEditForm } from './schedule-edit-form.tsx';
import type {
  EditableRepeat,
  ScheduleAuthor,
  ScheduleEdit,
  ScheduleItem,
  SchedulePageProps,
} from './types.ts';

interface Props<Repeat extends EditableRepeat> {
  readonly item: ScheduleItem<Repeat>;
  readonly page: SchedulePageProps<Repeat>;
}

const STATE_WORDS = {
  scheduled: 'Scheduled',
  held: 'Held',
  opened: 'Opened',
  cancelled: 'Cancelled',
} as const;

const stateStyles = css({
  borderRadius: 'chip',
  paddingInline: '10px',
  paddingBlock: '4px',
  textStyle: 'chip',
  backgroundColor: 'surface',
  color: 'textMuted',
  '&[data-state=scheduled]': { backgroundColor: 'bright.yellow', color: 'text.onBright' },
  '&[data-state=held]': { backgroundColor: 'bright.pink', color: 'text.onBright' },
});

const messageStyles = css({
  textStyle: 'panelTitle',
  _phone: { textStyle: 'menuPlace' },
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
});

export function ScheduleRow<Repeat extends EditableRepeat>(props: Props<Repeat>): ReactNode {
  const item = props.item;
  const page = props.page;
  const zone = page.zone;
  const queryClient = useQueryClient();
  const actions = page.useActions(item);
  const [isEditing, setEditing] = useState(false);

  const readAgain = () =>
    queryClient.invalidateQueries({ queryKey: buildOperationKey('conversation.list-schedules') });

  const edit = useMutation({
    mutationFn: (change: ScheduleEdit<Repeat>) => actions.edit(change),
    onSuccess: () => {
      setEditing(false);
    },
    onSettled: readAgain,
  });

  const cancel = useMutation({ mutationFn: actions.cancel, onSettled: readAgain });
  const isDisabled = actions.isDisabled === true || edit.isPending || cancel.isPending;
  const fixedZone = 'schedule' in item.when ? item.when.schedule.zone : 'owner';
  const nextZone = fixedZone === 'owner' ? zone : fixedZone;
  const next = item.nextAtMs === null ? null : new Date(item.nextAtMs);

  const oneOpening =
    'at' in item.when &&
    item.when.at === item.nextAtMs &&
    nextZone !== null &&
    item.timing.endsWith(`(${nextZone})`);

  const sameAgent =
    item.author.kind === 'agent' &&
    item.author.agentID === item.agentID &&
    item.setBy.kind === 'agent' &&
    item.setBy.agentID === item.agentID;

  const canChange = item.state === 'scheduled' || item.state === 'held';

  const formatAuthor = (author: ScheduleAuthor) =>
    author.kind === 'user' ? 'You' : page.formatAgent(author.agentID);

  return (
    <li className={pageStyles.row} id={item.scheduleID} tabIndex={-1}>
      <div className={pageStyles.actions}>
        <span className={stateStyles} data-state={item.state}>
          {STATE_WORDS[item.state]}
        </span>
        {next === null || nextZone === null || oneOpening ? null : (
          <span className={css({ textStyle: 'noteStrong' })}>
            Next{' '}
            <time dateTime={next.toISOString()}>
              {next.toLocaleString(undefined, {
                timeZone: nextZone,
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
              })}{' '}
              · {nextZone}
            </time>
          </span>
        )}
      </div>
      {item.message.length > 160 || item.message.split('\n').length > 3 ? (
        <Disclosure label={<span className={css({ lineClamp: '2' })}>{item.message}</span>}>
          <p className={css({ whiteSpace: 'pre-wrap' })}>{item.message}</p>
        </Disclosure>
      ) : (
        <p className={messageStyles}>{item.message}</p>
      )}
      <p>
        {oneOpening && next !== null ? (
          <time dateTime={next.toISOString()}>{item.timing}</time>
        ) : (
          item.timing
        )}
      </p>
      {item.reason === null ? null : (
        <p className={css({ textStyle: 'noteStrong' })}>{item.reason}</p>
      )}
      <p className={pageStyles.muted}>
        {sameAgent ? (
          <>{page.formatAgent(item.agentID)} wrote and scheduled this for themselves.</>
        ) : (
          <>
            Opens for {page.formatAgent(item.agentID)} · Written by {formatAuthor(item.author)} ·
            Set by {formatAuthor(item.setBy)}
          </>
        )}
      </p>
      {item.originThreadID === null ? null : <p>{page.renderOrigin(item.originThreadID)}</p>}
      {canChange && isEditing && zone !== null ? (
        <ScheduleEditForm
          isDisabled={isDisabled}
          item={item}
          onClose={() => {
            setEditing(false);

            edit.reset();
          }}
          onEdit={(change) => {
            edit.mutate(change);
          }}
          zone={zone}
        />
      ) : null}
      {canChange && !isEditing ? (
        <div className={pageStyles.actions}>
          <Pressable
            kind="plain"
            size="small"
            label="Edit schedule"
            disabled={isDisabled || zone === null}
            onClick={() => {
              setEditing(true);
            }}
          />
          <Pressable
            kind="plain"
            size="small"
            label={cancel.isPending ? 'Cancelling…' : 'Cancel schedule'}
            disabled={isDisabled}
            onClick={() => {
              cancel.mutate();
            }}
          />
        </div>
      ) : null}
      {actions.wait}
      {edit.isError ? (
        <p role="alert">{describePressError('The schedule did not change.', edit.error)}</p>
      ) : null}
      {cancel.isError ? (
        <p role="alert">{describePressError('The schedule did not cancel.', cancel.error)}</p>
      ) : null}
    </li>
  );
}

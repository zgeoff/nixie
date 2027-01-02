import { ActionMenu, Badge, ConfirmDialog, Notice, Row, RowToggle } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { PressError } from '../../../system/act/press-error.tsx';
import { ScheduleEditForm } from './schedule-edit-form.tsx';
import type { ScheduleEdit, ScheduleItem, SchedulePageProps } from './types.ts';

interface ScheduleRowProps {
  readonly item: ScheduleItem;
  readonly page: SchedulePageProps;
}

const STATE_WORDS = {
  held: 'Held',
  opened: 'Opened',
  cancelled: 'Cancelled',
} as const;

// A long message shows two lines until you open it.
const messageStyles = css({
  whiteSpace: 'pre-wrap',
  '[aria-expanded=false] &': { lineClamp: '2' },
});

export function ScheduleRow(props: ScheduleRowProps): ReactNode {
  const item = props.item;
  const page = props.page;
  const zone = page.zone;
  const queryClient = useQueryClient();
  const actions = page.useActions(item);
  const rowRef = useRef<HTMLLIElement>(null);
  const [dialog, setDialog] = useState<'edit' | 'cancel' | null>(null);
  const [isOpen, setOpen] = useState(false);

  const close = () => {
    setDialog(null);
  };

  const readAgain = () =>
    queryClient.invalidateQueries({ queryKey: buildOperationKey('conversation.list-schedules') });

  const edit = useMutation({
    mutationFn: (change: ScheduleEdit) => actions.edit(change),
    onSuccess: close,
    onSettled: readAgain,
  });

  const cancel = useMutation({
    mutationFn: actions.cancel,
    onError: readAgain,
    onSuccess: async () => {
      await readAgain();

      // The dialog gives the focus back as it closes, so the row has to be gone by then.
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

      close();
    },
  });

  const dismiss = () => {
    close();

    edit.reset();
    cancel.reset();
  };

  const isDisabled = actions.isDisabled === true || edit.isPending || cancel.isPending;
  const isHeldOpen = actions.canLeave !== true;
  const fixedZone = 'schedule' in item.when ? item.when.schedule.zone : 'owner';
  const nextZone = fixedZone === 'owner' ? zone : fixedZone;
  const next = item.nextAtMs === null ? null : new Date(item.nextAtMs);

  const isOneOpening =
    'at' in item.when &&
    item.when.at === item.nextAtMs &&
    nextZone !== null &&
    item.timing.endsWith(`(${nextZone})`);

  const canChange = item.state === 'scheduled' || item.state === 'held';
  const isLong = item.message.length > 160 || item.message.split('\n').length > 3;
  const message = <span className={messageStyles}>{item.message}</span>;

  return (
    <Row
      end={
        canChange ? (
          <ActionMenu
            items={[
              {
                label: 'Edit schedule',
                disabled: isDisabled || zone === null,
                onSelect: () => {
                  setDialog('edit');
                },
              },
              {
                label: 'Cancel schedule',
                disabled: isDisabled,
                onSelect: () => {
                  setDialog('cancel');
                },
              },
            ]}
            label={`Schedule actions for ${item.message}`}
          />
        ) : null
      }
      facts={
        <>
          <p>
            {isOneOpening && next !== null ? (
              <time dateTime={next.toISOString()}>{item.timing}</time>
            ) : (
              item.timing
            )}
          </p>
          {next === null || nextZone === null || isOneOpening ? null : (
            <p>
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
            </p>
          )}
          <ScheduleCredits item={item} page={page} />
        </>
      }
      id={item.scheduleID}
      mark={
        item.state === 'scheduled' ? null : (
          <Badge tone={item.state === 'held' ? 'pink' : 'plain'}>{STATE_WORDS[item.state]}</Badge>
        )
      }
      ref={rowRef}
      tabIndex={-1}
      title={
        isLong ? (
          <RowToggle isOpen={isOpen} onToggle={setOpen}>
            {message}
          </RowToggle>
        ) : (
          message
        )
      }
    >
      {item.reason === null ? null : <Notice tone="pink">{item.reason}</Notice>}
      {canChange && dialog === 'edit' && zone !== null ? (
        <ScheduleEditForm
          isDisabled={isDisabled}
          isPending={edit.isPending && isHeldOpen}
          item={item}
          onClose={dismiss}
          onEdit={(change) => {
            edit.mutate(change);
          }}
          status={
            <>
              {actions.wait}
              <PressError error={edit.error}>The schedule did not change.</PressError>
            </>
          }
          zone={zone}
        />
      ) : null}
      {canChange && dialog === 'cancel' ? (
        <ConfirmDialog
          cancelLabel="Keep schedule"
          confirmLabel={cancel.isPending ? 'Cancelling…' : 'Cancel schedule'}
          heading="Cancel schedule?"
          isDisabled={isDisabled}
          isPending={cancel.isPending && isHeldOpen}
          onCancel={dismiss}
          onConfirm={() => {
            cancel.mutate();
          }}
          returnFocusTo={rowRef}
          status={
            <>
              {actions.wait}
              <PressError error={cancel.error}>The schedule did not cancel.</PressError>
            </>
          }
        >
          <p className={messageStyles}>{item.message}</p>
          <p>
            {'schedule' in item.when
              ? 'No more threads will open on this schedule.'
              : 'This thread won’t open.'}
          </p>
        </ConfirmDialog>
      ) : null}
    </Row>
  );
}

// Who wrote the message, who scheduled it, for which agent, and the thread it came from.
function ScheduleCredits(props: ScheduleRowProps): ReactNode {
  const item = props.item;
  const page = props.page;
  const author = item.author.kind === 'user' ? null : item.author.agentID;
  const setBy = item.setBy.kind === 'user' ? null : item.setBy.agentID;
  const isSame = author === setBy;
  const setter = setBy === null ? 'You' : page.formatAgent(setBy).replace(/^an agent/u, 'An agent');

  return (
    <p>
      <span>
        {setter} {isSame ? 'wrote and scheduled' : 'scheduled'} this for{' '}
        {setBy === item.agentID ? 'themselves' : page.formatAgent(item.agentID)}.
      </span>{' '}
      {isSame ? null : (
        <span>Written by {author === null ? 'you' : page.formatAgent(author)}.</span>
      )}{' '}
      {item.originThreadID === null ? null : page.renderOrigin(item.originThreadID)}
    </p>
  );
}

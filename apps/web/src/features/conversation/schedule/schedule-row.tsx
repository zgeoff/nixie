import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { ActionMenu } from '../../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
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
  const [dialog, setDialog] = useState<'edit' | 'cancel' | null>(null);

  const close = () => {
    setDialog(null);
  };

  const readAgain = () =>
    queryClient.invalidateQueries({ queryKey: buildOperationKey('conversation.list-schedules') });

  const edit = useMutation({
    mutationFn: (change: ScheduleEdit<Repeat>) => actions.edit(change),
    onSuccess: close,
    onSettled: readAgain,
  });

  const cancel = useMutation({
    mutationFn: actions.cancel,
    onSuccess: close,
    onSettled: readAgain,
  });

  const dismiss = () => {
    close();

    edit.reset();
    cancel.reset();
  };

  const isDisabled = actions.isDisabled === true || edit.isPending || cancel.isPending;
  const fixedZone = 'schedule' in item.when ? item.when.schedule.zone : 'owner';
  const nextZone = fixedZone === 'owner' ? zone : fixedZone;
  const next = item.nextAtMs === null ? null : new Date(item.nextAtMs);

  const oneOpening =
    'at' in item.when &&
    item.when.at === item.nextAtMs &&
    nextZone !== null &&
    item.timing.endsWith(`(${nextZone})`);

  const sameAuthor =
    item.author.kind === 'user'
      ? item.setBy.kind === 'user'
      : item.setBy.kind === 'agent' && item.author.agentID === item.setBy.agentID;

  const forSelf = item.setBy.kind === 'agent' && item.setBy.agentID === item.agentID;
  const canChange = item.state === 'scheduled' || item.state === 'held';

  const formatAuthor = (author: ScheduleAuthor) =>
    author.kind === 'user' ? 'You' : page.formatAgent(author.agentID);

  return (
    <li className={pageStyles.row} id={item.scheduleID} tabIndex={-1}>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto',
          alignItems: 'center',
          gap: '2',
        })}
      >
        {item.message.length > 160 || item.message.split('\n').length > 3 ? (
          <Disclosure label={<span className={css({ lineClamp: '2' })}>{item.message}</span>}>
            <p className={css({ whiteSpace: 'pre-wrap' })}>{item.message}</p>
          </Disclosure>
        ) : (
          <p className={messageStyles}>{item.message}</p>
        )}
        {canChange ? (
          <ActionMenu
            label={`Schedule actions for ${item.message}`}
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
          />
        ) : null}
      </div>
      {item.state === 'scheduled' ? null : (
        <div className={pageStyles.actions}>
          <span className={stateStyles} data-state={item.state}>
            {STATE_WORDS[item.state]}
          </span>
          {item.reason === null ? null : <p>{item.reason}</p>}
        </div>
      )}
      <p>
        {oneOpening && next !== null ? (
          <time dateTime={next.toISOString()}>{item.timing}</time>
        ) : (
          item.timing
        )}
      </p>
      {next === null || nextZone === null || oneOpening ? null : (
        <p className={css({ textStyle: 'noteStrong' })}>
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
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: '3',
          rowGap: '1',
          textStyle: 'note',
          color: 'text.muted',
        })}
      >
        <p>
          {formatAuthor(item.setBy)} {sameAuthor ? 'wrote and scheduled' : 'scheduled'} this for{' '}
          {forSelf ? 'themselves' : page.formatAgent(item.agentID)}.
        </p>
        {sameAuthor ? null : <p>Written by {formatAuthor(item.author)}.</p>}
        {item.originThreadID === null ? null : page.renderOrigin(item.originThreadID)}
      </div>
      {canChange && dialog === 'edit' && zone !== null ? (
        <ConfirmationDialog heading="Edit schedule" onDismiss={edit.isPending ? null : dismiss}>
          <ScheduleEditForm
            isDisabled={isDisabled}
            item={item}
            onClose={dismiss}
            onEdit={(change) => {
              edit.mutate(change);
            }}
            zone={zone}
          />
          {actions.wait}
          {edit.isError ? (
            <p role="alert">{describePressError('The schedule did not change.', edit.error)}</p>
          ) : null}
        </ConfirmationDialog>
      ) : null}
      {canChange && dialog === 'cancel' ? (
        <ConfirmationDialog
          heading="Cancel schedule?"
          onDismiss={cancel.isPending ? null : dismiss}
        >
          <p className={messageStyles}>{item.message}</p>
          <p>
            {'schedule' in item.when
              ? 'No more threads will open on this schedule.'
              : 'This thread won’t open.'}
          </p>
          {actions.wait}
          {cancel.isError ? (
            <p role="alert">{describePressError('The schedule did not cancel.', cancel.error)}</p>
          ) : null}
          <ConfirmButtons
            cancelLabel="Keep schedule"
            confirmLabel={cancel.isPending ? 'Cancelling…' : 'Cancel schedule'}
            disabled={isDisabled}
            pending={cancel.isPending}
            onCancel={dismiss}
            onConfirm={() => {
              cancel.mutate();
            }}
          />
        </ConfirmationDialog>
      ) : null}
    </li>
  );
}

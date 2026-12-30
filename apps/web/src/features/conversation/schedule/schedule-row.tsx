import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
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
  const canChange = item.state === 'scheduled' || item.state === 'held';

  const formatAuthor = (author: ScheduleAuthor) =>
    author.kind === 'user' ? 'You' : page.formatAgent(author.agentID);

  return (
    <li className={pageStyles.row} id={item.scheduleID} tabIndex={-1}>
      <p>{item.message}</p>
      <p className={pageStyles.muted}>
        {STATE_WORDS[item.state]} · {item.timing}
        {item.nextAtMs === null ? null : (
          <>
            {' '}
            · Next <ShownTime atMs={item.nextAtMs} />
          </>
        )}
      </p>
      <p className={pageStyles.muted}>
        Opens for {page.formatAgent(item.agentID)} · Written by {formatAuthor(item.author)} · Set by{' '}
        {formatAuthor(item.setBy)}
      </p>
      {item.originThreadID === null ? null : <p>{page.renderOrigin(item.originThreadID)}</p>}
      {item.reason === null ? null : <p>{item.reason}</p>}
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
          <button
            className={pageStyles.button}
            disabled={isDisabled || zone === null}
            onClick={() => {
              setEditing(true);
            }}
            type="button"
          >
            Edit schedule
          </button>
          <button
            className={pageStyles.button}
            disabled={isDisabled}
            onClick={() => {
              cancel.mutate();
            }}
            type="button"
          >
            Cancel schedule
          </button>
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

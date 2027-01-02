import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { ModelsRead } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface RequestCopiesProps {
  readonly copies: NonNullable<ModelsRead['copies']>;
}

const HOURS_IN_DAY = 24;

// Turns the copies of model requests on, for a day or for good, and off, and deletes the ones there are.
export function RequestCopies(props: RequestCopiesProps): ReactNode {
  const copies = props.copies;
  const [isOpen, setOpen] = useState(false);

  const saving = useModelsChange('models.keep-copies', copies, () => {
    setOpen(false);
  });

  const deletes = copies.isOn ? 'Stop and delete the copies' : 'Delete the copies';

  const buttons = [
    { label: 'Keep for 24 hours', forHours: HOURS_IN_DAY, isShown: true },
    {
      label: 'Always keep',
      forHours: 'always',
      isShown: !copies.isOn || copies.untilMs !== null,
    },
    { label: 'Stop', forHours: null, isShown: copies.isOn },
  ] as const;

  const close = () => {
    setOpen(false);
  };

  const feedback = (
    <>
      <PressWait press={saving.press} />
      {saving.isError ? (
        <p role="alert">{describePressError('Couldn’t update request copies.', saving.error)}</p>
      ) : null}
    </>
  );

  return (
    <section
      aria-labelledby="models-copies"
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '3',
        paddingBlock: '5',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading} id="models-copies">
          Copies of requests
        </h2>
        <ActionMenu
          label="Request copy actions"
          items={[
            {
              label: deletes,
              disabled: saving.isPending,
              onSelect: () => {
                setOpen(true);
              },
            },
          ]}
        />
      </div>
      <div className={css({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '2' })}>
        <span
          className={css({
            paddingInline: '3',
            paddingBlock: '1',
            borderRadius: 'round',
            textStyle: 'noteStrong',
            backgroundColor: 'bg.slip',
            '&[data-on]': { backgroundColor: 'bright.sky', color: 'text.onBright' },
          })}
          data-on={copies.isOn || undefined}
        >
          {copies.isOn ? 'On' : 'Off'}
        </span>
        {copies.isOn && copies.untilMs !== null ? (
          <span>
            Until <ShownTime atMs={copies.untilMs} />
          </span>
        ) : null}
      </div>
      <p className={pageStyles.muted}>
        Download requests with messages and tool results from the conversation. Stopping leaves
        saved copies in place.
      </p>
      <div className={pageStyles.actions}>
        {buttons
          .filter((button) => button.isShown)
          .map((button) => (
            <Pressable
              key={button.label}
              label={button.label}
              size="small"
              kind="plain"
              disabled={saving.isPending}
              onClick={() => {
                saving.mutate({ forHours: button.forHours });
              }}
            />
          ))}
      </div>
      {isOpen ? (
        <ConfirmationDialog heading={`${deletes}?`} onDismiss={saving.isPending ? null : close}>
          <p>
            You’ll lose all saved requests.{' '}
            {copies.isOn ? 'Nixie will stop saving new ones.' : null}
          </p>
          <ConfirmButtons
            confirmLabel="Delete them"
            cancelLabel="Keep"
            disabled={saving.isPending}
            pending={saving.isPending}
            onCancel={close}
            onConfirm={() => {
              saving.mutate({ forHours: null, drop: true });
            }}
          />
          {feedback}
        </ConfirmationDialog>
      ) : (
        feedback
      )}
    </section>
  );
}

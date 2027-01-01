import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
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
    { label: 'Keep them for a day', forHours: HOURS_IN_DAY, isShown: true },
    {
      label: 'Always keep them',
      forHours: 'always',
      isShown: !copies.isOn || copies.untilMs !== null,
    },
    { label: 'Stop', forHours: null, isShown: copies.isOn },
  ] as const;

  return (
    <section aria-labelledby="models-copies" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="models-copies">
        Copies of requests
      </h2>
      <p>
        {copies.isOn
          ? 'nixie saves a copy of each model request'
          : 'nixie isn’t saving new requests'}
        {copies.untilMs === null ? null : (
          <>
            {' '}
            until <ShownTime atMs={copies.untilMs} />
          </>
        )}
        .
      </p>
      <p className={pageStyles.muted}>
        Each copy includes your messages and tool results. Download it from the conversation.
        Stopping leaves existing copies in place.
      </p>
      {isOpen ? (
        <div aria-label={deletes} className={pageStyles.stack} role="group">
          <span>
            Delete every copy that nixie has?{' '}
            {copies.isOn ? 'It keeps no more until you turn them on again. ' : null}
            You can't get them back.
          </span>
          <ConfirmButtons
            confirmLabel="Delete them"
            cancelLabel="Keep"
            disabled={saving.isPending}
            pending={saving.isPending}
            onCancel={() => {
              setOpen(false);
            }}
            onConfirm={() => {
              saving.mutate({ forHours: null, drop: true });
            }}
          />
        </div>
      ) : (
        <div className={pageStyles.stack}>
          <div className={pageStyles.actions}>
            {buttons
              .filter((button) => button.isShown)
              .map((button) => (
                <button
                  className={pageStyles.button}
                  disabled={saving.isPending}
                  key={button.label}
                  onClick={() => {
                    saving.mutate({ forHours: button.forHours });
                  }}
                  type="button"
                >
                  {button.label}
                </button>
              ))}
          </div>
          <button
            className={pageStyles.button}
            disabled={saving.isPending}
            onClick={() => {
              setOpen(true);
            }}
            type="button"
          >
            {deletes}
          </button>
        </div>
      )}
      <PressWait press={saving.press} />
      {saving.isError ? (
        <p role="alert">{describePressError('That was not changed.', saving.error)}</p>
      ) : null}
    </section>
  );
}

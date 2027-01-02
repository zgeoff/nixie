import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import { NamedModelForm } from './named-model-form.tsx';
import type { ModelsRead, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface NamedModelRowProps {
  readonly name: string;
  readonly addLabel: string;
  readonly model: ShownNamedModel;
  readonly models: ModelsRead;
}

// One model that an agent can choose, with the buttons that change it and remove it.
export function NamedModelRow(props: NamedModelRowProps): ReactNode {
  const name = props.name;
  const model = props.model;
  const [open, setOpen] = useState<'change' | 'remove' | null>(null);

  const close = (): void => {
    setOpen(null);
  };

  const saving = useModelsChange('models.choose', model, close);
  const shown = findShownModel(props.models.providers, model.choice);

  if (open === 'change') {
    return (
      <li className={pageStyles.row}>
        <NamedModelForm
          addLabel={props.addLabel}
          models={props.models}
          named={{ name, model }}
          onClose={close}
        />
      </li>
    );
  }

  return (
    <li className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <div>
          <h3 className={css({ textStyle: 'panelTitle' })}>{name}</h3>
          <p>{model.about}</p>
          <p className={pageStyles.muted}>
            {shown?.model.name ?? model.choice.model} ·{' '}
            {shown?.provider.name ?? model.choice.provider} · {model.choice.effort} effort
          </p>
          <p className={pageStyles.muted}>{formatPrices(shown?.model.prices ?? null)}</p>
          {model.waiting === null ? null : <span role="alert">{model.waiting}</span>}
        </div>
        {open === 'remove' ? (
          <div aria-label={`Remove ${name}`} className={pageStyles.stack} role="group">
            <span>
              Remove {name}? Any thread using it waits on its next turn until you restore the name
              or choose another model.
            </span>
            <ConfirmButtons
              confirmLabel="Remove it"
              cancelLabel="Keep"
              disabled={saving.isPending}
              pending={saving.isPending}
              onCancel={close}
              onConfirm={() => {
                saving.mutate({ agentModels: { [name]: null } });
              }}
            />
          </div>
        ) : (
          <div className={pageStyles.actions}>
            <button
              aria-label={`Change ${name}`}
              className={pageStyles.button}
              onClick={() => {
                setOpen('change');
              }}
              type="button"
            >
              Change
            </button>
            <button
              aria-label={`Remove ${name}`}
              className={pageStyles.button}
              onClick={() => {
                setOpen('remove');
              }}
              type="button"
            >
              Remove
            </button>
          </div>
        )}
      </div>
      <PressWait press={saving.press} />
      {saving.isError ? (
        <p role="alert">{describePressError('It was not removed.', saving.error)}</p>
      ) : null}
    </li>
  );
}

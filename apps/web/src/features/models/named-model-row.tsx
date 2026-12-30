import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import { NamedModelForm } from './named-model-form.tsx';
import type { ModelsRead, NamedModelsField, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface NamedModelRowProps {
  readonly name: string;
  readonly field: NamedModelsField;
  readonly addLabel: string;
  readonly model: ShownNamedModel;
  readonly models: ModelsRead;
}

// One model that a task can ask for, with the buttons that change it and remove it.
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
          field={props.field}
          models={props.models}
          named={{ name, model }}
          onClose={close}
        />
      </li>
    );
  }

  return (
    <li className={pageStyles.row}>
      <span>
        {name}: {shown?.model.name ?? model.choice.model}
      </span>
      <span className={pageStyles.muted}>
        {model.about} {formatPrices(shown?.model.prices ?? null)}
      </span>
      {model.waiting === null ? null : <span role="alert">{model.waiting}</span>}
      {open === 'remove' ? (
        <div aria-label={`Remove ${name}`} className={pageStyles.confirmation} role="group">
          <span>
            Remove {name}?{' '}
            {props.field === 'taskModels'
              ? 'A task that is on it already waits until you give the name back or move the task to another model.'
              : 'Any thread using it waits on its next turn until you restore the name or choose another model.'}
          </span>
          <button
            disabled={saving.isPending}
            onClick={() => {
              saving.mutate({ [props.field]: { [name]: null } });
            }}
            type="button"
          >
            Remove it
          </button>
          <button disabled={saving.isPending} onClick={close} type="button">
            Keep
          </button>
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
      <PressWait press={saving.press} />
      {saving.isError ? (
        <p role="alert">{describePressError('It was not removed.', saving.error)}</p>
      ) : null}
    </li>
  );
}

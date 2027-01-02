import { ActionMenu, ConfirmDialog, Notice, Pressable, Row } from '@heynixie/design-system';
import type { ReactNode, RefObject } from 'react';
import { useState } from 'react';
import { ChoiceSummary } from './choice-summary.tsx';
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import { NamedModelForm } from './named-model-form.tsx';
import { PressFeedback } from './press-feedback.tsx';
import type { ModelsRead, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

interface NamedModelRowProps {
  readonly name: string;
  readonly preferred: readonly string[];
  readonly model: ShownNamedModel;
  readonly models: ModelsRead;

  // takes the focus once the row is gone
  readonly addRef: RefObject<HTMLButtonElement | null>;
}

// One model that an agent can choose, with the buttons that change it and remove it.
export function NamedModelRow(props: NamedModelRowProps): ReactNode {
  const name = props.name;
  const model = props.model;
  const models = props.models;
  const choice = model.choice;
  const [open, setOpen] = useState<'change' | 'remove' | null>(null);

  const close = (): void => {
    setOpen(null);
  };

  const saving = useModelsChange('models.choose', model, close);
  const prices = findShownModel(models.providers, choice)?.model.prices ?? null;

  const preferred = new Intl.ListFormat('en').format(props.preferred);

  return (
    <Row
      aria-label={name}
      end={
        <>
          <Pressable
            aria-label={`Edit ${name}`}
            kind="plain"
            label="Edit"
            onClick={() => {
              setOpen('change');
            }}
            size="small"
          />
          <ActionMenu
            items={[
              {
                label: 'Remove',
                onSelect: () => {
                  setOpen('remove');
                },
              },
            ]}
            label={`Actions for ${name}`}
          />
        </>
      }
      facts={
        <>
          <p>{model.about}</p>
          <p>
            <ChoiceSummary choice={choice} models={models} /> · {choice.effort} effort
            {choice.upstream === undefined ? null : ` · via ${choice.upstream}`}
          </p>
          <p>{formatPrices(prices)}</p>
          {props.preferred.length > 0 ? <p>Preferred by {preferred}</p> : null}
        </>
      }
      title={name}
      titleLevel={3}
    >
      {model.waiting === null ? null : (
        <div role="alert">
          <Notice tone="pink">{model.waiting}</Notice>
        </div>
      )}
      {open === 'change' ? (
        <NamedModelForm models={models} named={{ name, model }} onClose={close} />
      ) : null}
      {open === 'remove' ? (
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Remove"
          heading={`Remove ${name}?`}
          isDisabled={saving.isPending}
          isPending={saving.isBusy}
          onCancel={close}
          onConfirm={() => {
            saving.mutate({ agentModels: { [name]: null } });
          }}
          returnFocusTo={props.addRef}
          status={
            <PressFeedback error={saving.error} press={saving.press} waiting="Removing it">
              The model was not removed.
            </PressFeedback>
          }
        >
          {props.preferred.length > 0 ? <p>Preferred by {preferred}.</p> : null}
          <p>A thread that uses it waits until you add this name again or choose another model.</p>
        </ConfirmDialog>
      ) : null}
    </Row>
  );
}

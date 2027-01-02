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
import { findShownModel } from './find-shown-model.ts';
import { formatPrices } from './format-prices.ts';
import { NamedModelForm } from './named-model-form.tsx';
import type { ModelsRead, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface NamedModelRowProps {
  readonly name: string;
  readonly preferred: readonly string[];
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
  const prices = shown?.model.prices ?? null;

  const preferred = new Intl.ListFormat('en').format(props.preferred);

  return (
    <li className={pageStyles.row} aria-label={name}>
      <div className={pageStyles.rowHeader}>
        <h3 className={css({ textStyle: 'listTitle', _phone: { textStyle: 'listTitlePhone' } })}>
          {name}
        </h3>
        <div className={pageStyles.actions}>
          <Pressable
            kind="plain"
            size="small"
            label="Edit"
            aria-label={`Edit ${name}`}
            onClick={() => {
              setOpen('change');
            }}
          />
          <ActionMenu
            label={`Actions for ${name}`}
            items={[
              {
                label: 'Remove',
                onSelect: () => {
                  setOpen('remove');
                },
              },
            ]}
          />
        </div>
      </div>
      <p>{model.about}</p>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '2',
          textStyle: 'note',
          color: 'text.muted',
          '& strong': {
            textStyle: 'noteStrong',
            color: 'text',
            backgroundColor: 'bg.slip',
            borderRadius: 'panelField',
            paddingInline: '2',
            paddingBlock: '1',
          },
        })}
      >
        <strong>{shown?.model.name ?? model.choice.model}</strong>
        <span>{shown?.provider.name ?? model.choice.provider}</span>
        <span>{model.choice.effort} effort</span>
        {model.choice.upstream === undefined ? null : <span>via {model.choice.upstream}</span>}
      </div>
      <p className={pageStyles.muted}>{prices === null ? 'Price unknown' : formatPrices(prices)}</p>
      {props.preferred.length > 0 ? (
        <p className={pageStyles.muted}>Preferred by {preferred}</p>
      ) : null}
      {model.waiting === null ? null : <p role="alert">{model.waiting}</p>}
      {open === 'change' ? (
        <NamedModelForm models={props.models} named={{ name, model }} onClose={close} />
      ) : null}
      {open === 'remove' ? (
        <ConfirmationDialog heading={`Remove ${name}?`} onDismiss={saving.isPending ? null : close}>
          {props.preferred.length > 0 ? <p>Preferred by {preferred}</p> : null}
          <p>Any thread using it waits for you to restore this name or choose another model.</p>
          <ConfirmButtons
            confirmLabel="Remove"
            cancelLabel="Keep"
            disabled={saving.isPending}
            pending={saving.isPending}
            onCancel={close}
            onConfirm={() => {
              saving.mutate({ agentModels: { [name]: null } });
            }}
          />
          <PressWait press={saving.press} />
          {saving.isError ? (
            <p role="alert">{describePressError('Couldn’t remove the model.', saving.error)}</p>
          ) : null}
        </ConfirmationDialog>
      ) : null}
    </li>
  );
}

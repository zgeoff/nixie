import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ChoiceFields } from './choice-fields.tsx';
import { findShownModel } from './find-shown-model.ts';
import type { ModelsRead, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface NamedModelFormProps {
  readonly models: ModelsRead;

  // The one to change, or null to add one.
  readonly named: { readonly name: string; readonly model: ShownNamedModel } | null;
  readonly onClose: () => void;
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;

// Adds or changes a model that an agent can choose by name.
export function NamedModelForm(props: NamedModelFormProps): ReactNode {
  const models = props.models;
  const saved = props.named?.model ?? null;
  const [name, setName] = useState(props.named?.name ?? '');
  const [edited, setEdited] = useState(false);
  const [choice, setChoice] = useState(saved?.choice ?? null);
  const [about, setAbout] = useState(saved?.about ?? '');
  const saving = useModelsChange('models.choose', models, props.onClose);
  const isTaken = props.named === null && Object.hasOwn(models.agentModels, name);
  const isValid = NAME_PATTERN.test(name) && !isTaken && about.trim() !== '' && choice !== null;
  const heading = props.named === null ? 'Add a model for agents' : `Edit ${name}`;
  const blocked = saving.isPending && saving.press.state !== 'waiting-for-tap';

  return (
    <ConfirmationDialog size="form" heading={heading} onDismiss={blocked ? null : props.onClose}>
      <form
        aria-label={heading}
        className={pageStyles.stack}
        onSubmit={(event) => {
          event.preventDefault();

          if (isValid && !saving.isPending && choice !== null) {
            saving.mutate({ agentModels: { [name]: { choice, about } } });
          }
        }}
      >
        <fieldset
          disabled={saving.isPending}
          className={css({
            display: 'grid',
            gridTemplateColumns: 'minmax(0,1fr)',
            minWidth: '0',
            gap: '4',
            '& input, & select': { scrollMarginBottom: '6rem', backgroundColor: 'canvas' },
          })}
        >
          <ChoiceFields
            purpose="conversation"
            current={saved?.choice ?? null}
            none={null}
            onPick={(next) => {
              setChoice(next);

              if (
                props.named === null &&
                !edited &&
                next !== null &&
                (choice?.model !== next.model || choice.provider !== next.provider)
              ) {
                setName(suggestName(models, next));
              }
            }}
            picked={choice}
            providers={models.providers}
          >
            {props.named === null ? (
              <TextField
                autoCapitalize="none"
                {...(name !== '' && !NAME_PATTERN.test(name)
                  ? {
                      error:
                        'Start with a lowercase letter or number. Use only lowercase letters, numbers and hyphens.',
                    }
                  : {})}
                spellCheck={false}
                required
                label="Name"
                placeholder="deep-work"
                onChange={(event) => {
                  setName(event.target.value.trim());
                  setEdited(true);
                }}
                type="text"
                value={name}
              />
            ) : (
              <p className={pageStyles.muted}>
                Your changes apply to every agent and thread using <strong>{name}</strong>.
              </p>
            )}
            {isTaken ? <p role="alert">You already have a model named {name}.</p> : null}
            <TextField
              hint="Agents read this when choosing a model."
              label="What it is for"
              required
              onChange={(event) => {
                setAbout(event.target.value);
              }}
              placeholder="Planning and detailed reviews"
              type="text"
              value={about}
            />
          </ChoiceFields>
        </fieldset>
        <div
          className={css({
            position: 'sticky',
            bottom: '0',
            zIndex: '1',
            paddingBlock: '3',
            borderTopWidth: '1px',
            borderColor: 'border.hairline',
            backgroundColor: 'bg.card',
            display: 'grid',
            gap: '2',
          })}
        >
          <div className={pageStyles.actions}>
            <Pressable
              kind="sky"
              size="medium"
              disabled={saving.isPending || !isValid}
              type="submit"
              label="Save model"
            />
            <Pressable
              kind="plain"
              size="medium"
              disabled={blocked}
              onClick={props.onClose}
              type="button"
              label="Cancel"
            />
          </div>
          <PressWait press={saving.press} />
          {saving.isError ? (
            <p role="alert">{describePressError('The model was not saved.', saving.error)}</p>
          ) : null}
        </div>
      </form>
    </ConfirmationDialog>
  );
}

function suggestName(models: ModelsRead, choice: ShownNamedModel['choice']): string {
  const model = findShownModel(models.providers, choice)?.model;
  const base = toName(model?.name ?? '') || toName(choice.model) || 'model';
  let name = base;

  for (let suffix = 2; Object.hasOwn(models.agentModels, name); suffix += 1) {
    name = `${base}-${suffix}`;
  }

  return name;
}

function toName(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '');
}

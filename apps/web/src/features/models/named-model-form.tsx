import { FormDialog, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ChoiceFields } from './choice-fields.tsx';
import { findShownModel } from './find-shown-model.ts';
import { PressFeedback } from './press-feedback.tsx';
import type { ModelsRead, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

interface NamedModelFormProps {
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
  const isMisspelt = name !== '' && !NAME_PATTERN.test(name);
  const isValid = name !== '' && !isMisspelt && !isTaken && about.trim() !== '' && choice !== null;
  const takenIssue = isTaken ? `You already have a model named ${name}.` : undefined;

  return (
    <FormDialog
      canSubmit={isValid && !saving.isPending}
      heading={props.named === null ? 'Add a model for agents' : `Edit ${name}`}
      isPending={saving.isBusy}
      onClose={props.onClose}
      onSubmit={() => {
        if (choice !== null) {
          saving.mutate({ agentModels: { [name]: { choice, about } } });
        }
      }}
      status={
        <PressFeedback error={saving.error} press={saving.press} waiting="The model">
          The model was not saved.
        </PressFeedback>
      }
      submitLabel={saving.isPending ? 'Saving…' : 'Save model'}
    >
      {props.named === null ? null : (
        <p>Your changes apply to every agent and thread that uses it.</p>
      )}
      <ChoiceFields
        current={saved?.choice ?? null}
        isDisabled={saving.isPending}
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
        purpose="conversation"
      >
        {props.named === null ? (
          <TextField
            autoCapitalize="none"
            disabled={saving.isPending}
            error={
              isMisspelt
                ? 'Use only lowercase letters, numbers and hyphens, and start with a letter or a number.'
                : takenIssue
            }
            label="Name"
            onChange={(event) => {
              setName(event.target.value.trim());
              setEdited(true);
            }}
            placeholder="deep-work"
            required
            spellCheck={false}
            value={name}
          />
        ) : null}
        <TextField
          disabled={saving.isPending}
          hint="Agents read this when they choose a model."
          label="What it is for"
          onChange={(event) => {
            setAbout(event.target.value);
          }}
          placeholder="Planning and detailed reviews"
          required
          value={about}
        />
      </ChoiceFields>
    </FormDialog>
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

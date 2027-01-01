import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ChoiceFields } from './choice-fields.tsx';
import type { ModelsRead, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface NamedModelFormProps {
  readonly models: ModelsRead;
  readonly addLabel: string;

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
  const [choice, setChoice] = useState(saved?.choice ?? null);
  const [about, setAbout] = useState(saved?.about ?? '');
  const saving = useModelsChange('models.choose', models, props.onClose);
  const isTaken = props.named === null && Object.hasOwn(models.agentModels, name);
  const isValid = NAME_PATTERN.test(name) && !isTaken && about.trim() !== '' && choice !== null;

  return (
    <form
      aria-label={props.named === null ? props.addLabel : `Change ${name}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (isValid && !saving.isPending && choice !== null) {
          saving.mutate({ agentModels: { [name]: { choice, about } } });
        }
      }}
    >
      <fieldset disabled={saving.isPending} className={pageStyles.stack}>
        {props.named === null ? (
          <TextField
            autoCapitalize="none"
            autoFocus
            {...(name !== '' && !NAME_PATTERN.test(name)
              ? {
                  error:
                    'Start with a lowercase letter or number. Use only lowercase letters, numbers and hyphens.',
                }
              : {})}
            spellCheck={false}
            hint="Use lowercase letters, numbers and hyphens."
            label="Name"
            placeholder="deep-work"
            onChange={(event) => {
              setName(event.target.value.trim());
            }}
            type="text"
            value={name}
          />
        ) : (
          <h3 className={pageStyles.subheading}>Change {name}</h3>
        )}
        {isTaken ? (
          <p role="alert">There is a model named {name} already. Change that one.</p>
        ) : null}
        <ChoiceFields
          current={saved?.choice ?? null}
          none={null}
          onPick={setChoice}
          picked={choice}
          providers={models.providers}
        />
        <TextField
          hint="The assistant reads this to pick a model."
          label="What it is for"
          onChange={(event) => {
            setAbout(event.target.value);
          }}
          placeholder="Slow and thorough. For a plan or a review."
          type="text"
          value={about}
        />
      </fieldset>
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="small"
          disabled={saving.isPending || !isValid}
          type="submit"
          label="Save it"
        />
        <button
          className={pageStyles.button}
          disabled={saving.isPending}
          onClick={props.onClose}
          type="button"
        >
          Cancel
        </button>
      </div>
      <PressWait press={saving.press} />
      {saving.isError ? (
        <p role="alert">{describePressError('The model was not saved.', saving.error)}</p>
      ) : null}
    </form>
  );
}

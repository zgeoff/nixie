import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ChoiceFields } from './choice-fields.tsx';
import { fieldStyles } from './field-styles.ts';
import type { ModelsRead, NamedModelsField, ShownNamedModel } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface NamedModelFormProps {
  readonly models: ModelsRead;
  readonly field: NamedModelsField;
  readonly addLabel: string;

  // The one to change, or null to add one.
  readonly named: { readonly name: string; readonly model: ShownNamedModel } | null;
  readonly onClose: () => void;
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;

// Adds or changes a model that a task can ask for by name.
export function NamedModelForm(props: NamedModelFormProps): ReactNode {
  const models = props.models;
  const nameHintID = useId();
  const aboutHintID = useId();
  const saved = props.named?.model ?? null;
  const [name, setName] = useState(props.named?.name ?? '');
  const [choice, setChoice] = useState(saved?.choice ?? null);
  const [about, setAbout] = useState(saved?.about ?? '');
  const saving = useModelsChange('models.choose', models, props.onClose);
  const isTaken = props.named === null && Object.hasOwn(models[props.field], name);

  return (
    <form
      aria-label={props.named === null ? props.addLabel : `Change ${name}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (choice !== null) {
          saving.mutate({ [props.field]: { [name]: { choice, about } } });
        }
      }}
    >
      {props.named === null ? (
        <div className={fieldStyles.group}>
          <label className={fieldStyles.label}>
            Name
            <input
              aria-describedby={nameHintID}
              className={fieldStyles.field}
              onChange={(event) => {
                setName(event.target.value.trim());
              }}
              type="text"
              value={name}
            />
          </label>
          <p className={pageStyles.muted} id={nameHintID}>
            A lowercase word, such as careful or deep-work.
          </p>
        </div>
      ) : null}
      {isTaken ? <p role="alert">There is a model named {name} already. Change that one.</p> : null}
      <ChoiceFields
        current={saved?.choice ?? null}
        none={null}
        onPick={setChoice}
        picked={choice}
        providers={models.providers}
      />
      <div className={fieldStyles.group}>
        <label className={fieldStyles.label}>
          What it is for
          <input
            aria-describedby={aboutHintID}
            className={fieldStyles.field}
            onChange={(event) => {
              setAbout(event.target.value);
            }}
            placeholder="Slow and thorough. For a plan or a review."
            type="text"
            value={about}
          />
        </label>
        <p className={pageStyles.muted} id={aboutHintID}>
          The assistant reads this to pick a model.
        </p>
      </div>
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={
            saving.isPending ||
            isTaken ||
            choice === null ||
            about.trim() === '' ||
            !NAME_PATTERN.test(name)
          }
          type="submit"
        >
          Save it
        </button>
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

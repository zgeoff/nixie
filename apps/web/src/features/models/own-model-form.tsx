import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { EFFORTS } from './constants.ts';
import { fieldStyles } from './field-styles.ts';
import { parseOwnModelDraft } from './parse-own-model-draft.ts';
import { RateFields } from './rate-fields.tsx';
import { toOwnModelDraft } from './to-own-model-draft.ts';
import type { OwnModelDraft, ShownModel, ShownProvider } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface OwnModelFormProps {
  readonly provider: ShownProvider;

  // The model to change, or null to add one.
  readonly model: ShownModel | null;
  readonly onClose: () => void;
}

// Takes what the user knows of a model that the list lacks, or has wrong.
export function OwnModelForm(props: OwnModelFormProps): ReactNode {
  const provider = props.provider;
  const model = props.model;
  const [typedID, setTypedID] = useState('');
  const [draft, setDraft] = useState(() => toOwnModelDraft(model));
  const [issue, setIssue] = useState<string | null>(null);
  const saving = useModelsChange('models.set-model', provider, props.onClose);
  const id = model?.id ?? typedID.trim();
  const isTaken = model === null && provider.models.some((listed) => listed.id === id);

  const update = (fields: Partial<OwnModelDraft>): void => {
    setDraft({ ...draft, ...fields });
  };

  return (
    <form
      aria-label={model === null ? `Add a model to ${provider.name}` : `Change ${model.name}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        const parsed = parseOwnModelDraft(draft);

        if ('issue' in parsed) {
          setIssue(parsed.issue);

          return;
        }

        setIssue(null);

        saving.mutate({ provider: provider.id, id, model: parsed.model });
      }}
    >
      {model === null ? (
        <label className={fieldStyles.label}>
          ID, as the provider writes it
          <input
            className={fieldStyles.field}
            onChange={(event) => {
              setTypedID(event.target.value);
            }}
            type="text"
            value={typedID}
          />
        </label>
      ) : null}
      {isTaken ? (
        <p role="alert">
          {provider.name} has {id} already. Change that one.
        </p>
      ) : null}
      <label className={fieldStyles.label}>
        Context window, in tokens
        <input
          className={fieldStyles.field}
          inputMode="numeric"
          onChange={(event) => {
            update({ contextWindow: event.target.value });
          }}
          type="text"
          value={draft.contextWindow}
        />
      </label>
      <fieldset className={pageStyles.actions}>
        <legend>Efforts it takes</legend>
        {EFFORTS.map((effort) => (
          <label className={pageStyles.check} key={effort}>
            <input
              checked={draft.efforts.includes(effort)}
              onChange={(event) => {
                const efforts = event.target.checked
                  ? EFFORTS.filter((each) => each === effort || draft.efforts.includes(each))
                  : draft.efforts.filter((each) => each !== effort);

                update({
                  efforts,
                  usual: efforts.includes(draft.usual) ? draft.usual : (efforts[0] ?? draft.usual),
                });
              }}
              type="checkbox"
            />
            {effort}
          </label>
        ))}
      </fieldset>
      <label className={fieldStyles.label}>
        Usual effort
        <select
          className={fieldStyles.field}
          onChange={(event) => {
            update({
              usual: EFFORTS.find((effort) => effort === event.target.value) ?? draft.usual,
            });
          }}
          value={draft.usual}
        >
          {draft.efforts.map((effort) => (
            <option key={effort} value={effort}>
              {effort}
            </option>
          ))}
        </select>
      </label>
      <RateFields
        legend="Price, in dollars for a million tokens"
        onChange={(rates) => {
          update({ rates });
        }}
        rates={draft.rates}
      />
      <p className={pageStyles.muted}>
        Leave it all empty when you don’t know it. A dollar limit can’t hold a model with no price.
        An empty cache price counts as the input price, though some providers ask more for a write.
      </p>
      <details>
        <summary className={pageStyles.muted}>Long prompts, pictures and tools</summary>
        <div className={pageStyles.stack}>
          <label className={fieldStyles.label}>
            A prompt is long above this many tokens
            <input
              className={fieldStyles.field}
              inputMode="numeric"
              onChange={(event) => {
                update({ overTokens: event.target.value });
              }}
              type="text"
              value={draft.overTokens}
            />
          </label>
          <RateFields
            legend="Price of a request with a long prompt"
            onChange={(longRates) => {
              update({ longRates });
            }}
            rates={draft.longRates}
          />
          <label className={fieldStyles.label}>
            Pictures
            <select
              className={fieldStyles.field}
              onChange={(event) => {
                const value = event.target.value;

                update({ pictures: value === 'none' || value === 'some' ? value : 'unknown' });
              }}
              value={draft.pictures}
            >
              <option value="unknown">I don’t know</option>
              <option value="none">It takes none</option>
              <option value="some">It takes some</option>
            </select>
          </label>
          {draft.pictures === 'some' ? (
            <div className={pageStyles.actions}>
              <label className={fieldStyles.label}>
                Most pictures in one request
                <input
                  className={fieldStyles.field}
                  inputMode="numeric"
                  onChange={(event) => {
                    update({ pictureCount: event.target.value });
                  }}
                  type="text"
                  value={draft.pictureCount}
                />
              </label>
              <label className={fieldStyles.label}>
                Most MiB of pictures in one request
                <input
                  className={fieldStyles.field}
                  inputMode="decimal"
                  onChange={(event) => {
                    update({ pictureMebibytes: event.target.value });
                  }}
                  type="text"
                  value={draft.pictureMebibytes}
                />
              </label>
            </div>
          ) : null}
          <label className={pageStyles.check}>
            <input
              checked={draft.canLoadTools}
              onChange={(event) => {
                update({ canLoadTools: event.target.checked });
              }}
              type="checkbox"
            />
            It can load a tool in the middle of a conversation
          </label>
        </div>
      </details>
      {issue === null ? null : <p role="alert">{issue}</p>}
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={id === '' || isTaken || saving.isPending}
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
        {model?.isYours === true ? (
          <button
            className={pageStyles.button}
            disabled={saving.isPending}
            onClick={() => {
              saving.mutate({ provider: provider.id, id, model: null });
            }}
            type="button"
          >
            {model.isListed ? 'Go back to the list' : 'Remove it'}
          </button>
        ) : null}
      </div>
      <PressWait press={saving.press} />
      {saving.isError ? (
        <p role="alert">{describePressError('The model was not changed.', saving.error)}</p>
      ) : null}
    </form>
  );
}

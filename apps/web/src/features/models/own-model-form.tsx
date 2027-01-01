import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildEmptyModelDraft } from './build-empty-model-draft.ts';
import { EFFORTS } from './constants.ts';
import { fieldStyles } from './field-styles.ts';
import { parseOwnModelDraft } from './parse-own-model-draft.ts';
import { RateFields } from './rate-fields.tsx';
import type { OwnModelDraft, ShownProvider } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

export interface OwnModelFormProps {
  readonly provider: ShownProvider;
  readonly onClose: () => void;
}

// Takes what the user knows of a model that the list lacks.
export function OwnModelForm(props: OwnModelFormProps): ReactNode {
  const provider = props.provider;
  const [typedID, setTypedID] = useState('');
  const [draft, setDraft] = useState(buildEmptyModelDraft);
  const [issue, setIssue] = useState<string | null>(null);
  const saving = useModelsChange('models.set-model', provider, props.onClose);
  const id = typedID.trim();

  // One that the user typed before may be typed again, which puts it right while it is in use.
  const listed = provider.models.find((model) => model.id === id);
  const saveLabel = listed?.isYours === true ? 'Replace model' : 'Save it';
  const isTaken = listed?.isYours === false;

  const update = (fields: Partial<OwnModelDraft>): void => {
    setDraft({ ...draft, ...fields });
  };

  return (
    <form
      aria-label={`Add a model to ${provider.name}`}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '4',
        minWidth: '0',
        paddingBlock: '3',
        '& legend': { textStyle: 'menuGroup', marginBottom: '2' },
      })}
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
      <h3 className={pageStyles.subheading}>Add a model to {provider.name}</h3>
      <div className={fieldStyles.pair}>
        <TextField
          autoFocus
          label="ID, as the provider writes it"
          placeholder="example-2"
          {...(isTaken
            ? {
                error: `nixie already lists ${id} for ${provider.name}, so there is nothing to add.`,
              }
            : {})}
          spellCheck={false}
          autoCapitalize="none"
          onChange={(event) => {
            setTypedID(event.target.value);
          }}
          type="text"
          value={typedID}
        />

        <TextField
          label="Context window, in tokens"
          placeholder="128000"
          inputMode="numeric"
          onChange={(event) => {
            update({ contextWindow: event.target.value });
          }}
          type="text"
          value={draft.contextWindow}
        />
      </div>
      {listed?.isYours === true ? (
        <p role="status">
          You already added {id}. Saving replaces all its settings, including any prices you leave
          blank.
        </p>
      ) : null}
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'end',
          gap: '3',
          justifyContent: 'space-between',
        })}
      >
        <fieldset
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            gap: '4',
            minWidth: '0',
            '& label': { minHeight: '44px', cursor: 'pointer' },
          })}
        >
          <legend>Supported effort levels</legend>
          {EFFORTS.map((effort) => (
            <label className={pageStyles.check} key={effort}>
              <TickBox
                label={effort}
                isTicked={draft.efforts.includes(effort)}
                onTick={(isTicked) => {
                  const efforts = isTicked
                    ? EFFORTS.filter((each) => each === effort || draft.efforts.includes(each))
                    : draft.efforts.filter((each) => each !== effort);

                  update({
                    efforts,
                    usual: efforts.includes(draft.usual)
                      ? draft.usual
                      : (efforts[0] ?? draft.usual),
                  });
                }}
              />
              {effort}
            </label>
          ))}
        </fieldset>
        <label className={pageStyles.field}>
          Usual effort
          <select
            className={pageStyles.select}
            onChange={(event) => {
              update({
                usual: EFFORTS.find((effort) => effort === event.target.value) ?? draft.usual,
              });
            }}
            disabled={draft.efforts.length === 0}
            value={draft.usual}
          >
            {draft.efforts.map((effort) => (
              <option key={effort} value={effort}>
                {effort}
              </option>
            ))}
          </select>
        </label>
      </div>
      <RateFields
        legend="Price, in dollars for a million tokens"
        onChange={(rates) => {
          update({ rates });
        }}
        rates={draft.rates}
      />
      <p className={pageStyles.muted}>
        Leave prices blank if you don’t know them. If you enter prices, nixie uses the input price
        for any blank cache rates.
      </p>
      <Disclosure label="Long prompts, pictures and tools">
        <div className={pageStyles.stack}>
          <TextField
            label="A prompt is long above this many tokens"
            placeholder="100000"
            inputMode="numeric"
            onChange={(event) => {
              update({ overTokens: event.target.value });
            }}
            type="text"
            value={draft.overTokens}
          />
          <RateFields
            legend="Long prompts, in dollars for a million tokens"
            onChange={(longRates) => {
              update({ longRates });
            }}
            rates={draft.longRates}
          />
          <label className={pageStyles.field}>
            Pictures
            <select
              className={pageStyles.select}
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
            <div className={fieldStyles.pair}>
              <TextField
                label="Most pictures in one request"
                placeholder="4"
                inputMode="numeric"
                onChange={(event) => {
                  update({ pictureCount: event.target.value });
                }}
                type="text"
                value={draft.pictureCount}
              />
              <TextField
                label="Most MiB of pictures in one request"
                placeholder="8"
                inputMode="decimal"
                onChange={(event) => {
                  update({ pictureMebibytes: event.target.value });
                }}
                type="text"
                value={draft.pictureMebibytes}
              />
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
      </Disclosure>
      {issue === null ? null : <p role="alert">{issue}</p>}
      <div className={pageStyles.actions}>
        <Pressable
          kind="pink"
          size="medium"
          label={saving.isPending ? 'Saving…' : saveLabel}
          disabled={id === '' || isTaken || saving.isPending}
          type="submit"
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
        <p role="alert">{describePressError('The model was not added.', saving.error)}</p>
      ) : null}
    </form>
  );
}

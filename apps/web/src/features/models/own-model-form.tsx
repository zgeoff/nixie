import {
  Disclosure,
  FieldGrid,
  FormDialog,
  ListHeading,
  Notice,
  Select,
  Stack,
  TextField,
  TickGroup,
  TickRow,
  errorWordsStyles,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildEmptyModelDraft } from './build-empty-model-draft.ts';
import { EFFORTS } from './constants.ts';
import { parseOwnModelDraft } from './parse-own-model-draft.ts';
import { PressFeedback } from './press-feedback.tsx';
import { RateFields } from './rate-fields.tsx';
import type { OwnModelDraft, ShownProvider } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

interface OwnModelFormProps {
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
  const isReplacing = listed?.isYours === true;
  const isTaken = listed?.isYours === false;
  const saveLabel = isReplacing ? 'Replace model' : 'Save model';

  const update = (fields: Partial<OwnModelDraft>): void => {
    setDraft({ ...draft, ...fields });
  };

  return (
    <FormDialog
      canSubmit={id !== '' && !isTaken && !saving.isPending}
      heading={`Add a model to ${provider.name}`}
      isPending={saving.isBusy}
      onClose={props.onClose}
      onSubmit={() => {
        const parsed = parseOwnModelDraft(draft);

        if ('issue' in parsed) {
          setIssue(parsed.issue);

          return;
        }

        setIssue(null);

        saving.mutate({ provider: provider.id, id, model: parsed.model });
      }}
      status={
        <>
          {issue === null ? null : (
            <p className={errorWordsStyles} role="alert">
              {issue}
            </p>
          )}
          <PressFeedback error={saving.error} press={saving.press} waiting="Saving it">
            The model was not added.
          </PressFeedback>
        </>
      }
      submitLabel={saving.isPending ? 'Saving…' : saveLabel}
    >
      <FieldGrid>
        <TextField
          autoCapitalize="none"
          data-dialog-focus=""
          error={isTaken ? `${provider.name} already lists ${id}.` : undefined}
          label="ID, as the provider writes it"
          onChange={(event) => {
            setTypedID(event.target.value);
          }}
          placeholder="example-2"
          spellCheck={false}
          value={typedID}
        />
        <TextField
          inputMode="numeric"
          label="Context window"
          onChange={(event) => {
            update({ contextWindow: event.target.value });
          }}
          placeholder="128000"
          suffix="tokens"
          value={draft.contextWindow}
        />
      </FieldGrid>
      {isReplacing ? (
        <div role="status">
          <Notice tone="yellow">
            You already added {id}. Saving replaces all its settings, also the prices you leave
            blank.
          </Notice>
        </div>
      ) : null}
      <TickGroup legend="Supported effort levels">
        {EFFORTS.map((effort) => (
          <TickRow
            isTicked={draft.efforts.includes(effort)}
            key={effort}
            label={effort}
            onTick={(isTicked) => {
              const efforts = isTicked
                ? EFFORTS.filter((each) => each === effort || draft.efforts.includes(each))
                : draft.efforts.filter((each) => each !== effort);

              update({
                efforts,
                usual: efforts.includes(draft.usual) ? draft.usual : (efforts[0] ?? draft.usual),
              });
            }}
          />
        ))}
      </TickGroup>
      <Select
        disabled={draft.efforts.length === 0}
        label="Usual effort"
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
      </Select>
      <Stack gap="tight">
        <ListHeading
          detail="Dollars per million tokens. Leave them blank if you don’t know them. A blank cache price counts as the input price."
          level={3}
          size="label"
          title="Prices"
        />
        <RateFields
          name="Prices"
          onChange={(rates) => {
            update({ rates });
          }}
          rates={draft.rates}
        />
      </Stack>
      <Disclosure label="Long prompts, pictures and tools">
        <Stack>
          <TextField
            inputMode="numeric"
            label="A prompt is long above"
            onChange={(event) => {
              update({ overTokens: event.target.value });
            }}
            placeholder="100000"
            suffix="tokens"
            value={draft.overTokens}
          />
          <RateFields
            name="Prices for long prompts"
            onChange={(longRates) => {
              update({ longRates });
            }}
            rates={draft.longRates}
          />
          <Select
            label="Pictures"
            onChange={(event) => {
              const value = event.target.value;

              update({ pictures: value === 'none' || value === 'some' ? value : 'unknown' });
            }}
            value={draft.pictures}
          >
            <option value="unknown">I don’t know</option>
            <option value="none">It takes none</option>
            <option value="some">It takes some</option>
          </Select>
          {draft.pictures === 'some' ? (
            <FieldGrid>
              <TextField
                inputMode="numeric"
                label="Most pictures in one request"
                onChange={(event) => {
                  update({ pictureCount: event.target.value });
                }}
                placeholder="4"
                value={draft.pictureCount}
              />
              <TextField
                inputMode="decimal"
                label="Most MiB of pictures in one request"
                onChange={(event) => {
                  update({ pictureMebibytes: event.target.value });
                }}
                placeholder="8"
                value={draft.pictureMebibytes}
              />
            </FieldGrid>
          ) : null}
          <TickRow
            isTicked={draft.canLoadTools}
            label="It can load a tool in the middle of a conversation"
            onTick={(canLoadTools) => {
              update({ canLoadTools });
            }}
          />
        </Stack>
      </Disclosure>
    </FormDialog>
  );
}

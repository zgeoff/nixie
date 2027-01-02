import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildUnpricedProfiles } from './build-unpriced-profiles.ts';
import { ModelFacts } from './model-facts.tsx';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

export interface ProfileFormProps {
  readonly name: string;
  readonly missingProfiles: number;
  readonly adding?: boolean;
  readonly profile: ImagesSettings['profiles'][string];

  // Every profile, because a change sends them all.
  readonly settings: ImagesSettings;
}

// One profile: whom it draws with, which model, and what a picture of each size costs.
export function ProfileForm(props: ProfileFormProps): ReactNode {
  const adding = props.adding === true;
  const profile = props.profile;
  const currentProvider = props.settings.providers.find((item) => item.id === profile.provider);
  const [connectionID, setConnectionID] = useState(profile.connectionID ?? null);

  const catalogue = props.settings.catalogues?.find(
    (item) => item.connectionID === profile.connectionID && item.provider === profile.provider,
  );

  const spec =
    catalogue?.models.find((item) => item.model === profile.model) ??
    currentProvider?.models?.find((item) => item.model === profile.model);

  const [name, setName] = useState(props.name);
  const [removing, setRemoving] = useState(false);
  const duplicate = adding && Object.hasOwn(props.settings.profiles, name.trim());
  const isDefault = props.settings.defaultProfile === props.name;
  const blocked = props.missingProfiles > 0;

  const canEdit =
    !blocked ||
    (props.missingProfiles === 1 &&
      currentProvider === undefined &&
      props.settings.providers.length > 0);

  const canSwitchDefault =
    !blocked &&
    isDefault &&
    currentProvider?.isConnected === false &&
    Object.values(props.settings.profiles).some((other) =>
      props.settings.providers.some((item) => item.id === other.provider && item.isConnected),
    );

  const [provider, setProvider] = useState(profile.provider);
  const [model, setModel] = useState(profile.model);
  const [references, setReferences] = useState(String(profile.editReferences ?? ''));
  const selected = props.settings.providers.find((item) => item.id === provider);

  const selectedCatalogue = props.settings.catalogues?.find(
    (item) => item.connectionID === connectionID && item.provider === provider,
  );

  const unlisted = ![...(selectedCatalogue?.models ?? []), ...(selected?.models ?? [])].some(
    (item) => item.model === model.trim(),
  );

  const [isRefused, setRefused] = useState(false);
  const saving = useImagesChange(props.settings);

  const runSave = () => {
    if (!canEdit || selected === undefined || saving.isPending) {
      return;
    }

    if (model.trim() === '' || duplicate || name.trim() === '') {
      setRefused(true);

      return;
    }

    saving.run({
      ...(Object.keys(props.settings.profiles).length === 0 ? { defaultProfile: name.trim() } : {}),
      profiles: {
        ...buildUnpricedProfiles(props.settings.profiles),
        [name.trim()]: {
          provider,
          ...(connectionID === null ? {} : { connectionID }),
          model: model.trim(),
          ...(unlisted && references !== '' ? { editReferences: Number(references) } : {}),
        },
      },
    });
  };

  return (
    <form
      aria-label={`Profile ${props.name}`}
      className={css({
        display: 'grid',
        alignItems: 'start',
        gap: '2',
        gridTemplateColumns: { base: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) auto' },
        paddingBlock: '4',
        borderBottomWidth: '1px',
        borderColor: 'border.hairline',
        '& > *': { minWidth: '0' },
        '& > :is(details[open], [role], [data-field])': { gridColumn: '1 / -1' },
      })}
      onChange={() => {
        setRefused(false);
      }}
      onSubmit={(event) => {
        event.preventDefault();

        runSave();
      }}
    >
      {adding ? (
        <TextField
          label="Profile name"
          placeholder="Draft illustrations"
          hint="Choose a name you can ask for when you want this model."
          {...(duplicate ? { error: 'Choose a different profile name.' } : {})}
          maxLength={64}
          required
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      ) : (
        <div
          className={css({
            display: 'flex',
            gap: '14px',
            alignItems: 'start',
            '& > div': { minWidth: '0' },
          })}
        >
          <button
            className={css({
              color: isDefault ? 'text.onBright' : 'text',
              backgroundColor: isDefault ? 'bright.yellow' : 'bg.raised',
              borderColor: 'border.press',
              borderWidth: 'press',
              boxShadow: isDefault
                ? 'inset 0 -4px 0 {colors.lip.yellow}'
                : 'inset 0 -4px 0 {colors.lip.plain}',
              paddingBottom: '4px',
              borderRadius: 'round',
              flexShrink: 0,
              width: '44px',
              height: '44px',
              fontSize: '20px',
              _enabled: { _hover: { backgroundColor: 'bg.kept' } },
              _disabled: { opacity: isDefault ? 1 : 0.5 },
            })}
            type="button"
            aria-label={isDefault ? 'Default model' : 'Make it the default'}
            title={isDefault ? 'Default model' : `Make ${props.name} the default`}
            disabled={isDefault || saving.isPending || blocked}
            onClick={() => {
              saving.run({ defaultProfile: props.name });
            }}
          >
            {isDefault ? '★' : '☆'}
          </button>
          <div>
            <strong className={css({ textStyle: 'panelTitle' })}>
              {spec?.name ?? profile.model}
            </strong>
            <ModelFacts
              model={spec}
              editReferences={profile.editReferences}
              provider={currentProvider?.name ?? profile.provider}
              dollars={profile.dollars ?? spec?.dollars}
            />
            <p className={pageStyles.muted}>
              {props.name}
              {isDefault ? ', the default' : ''}
            </p>
            {currentProvider === undefined ? (
              <p className={css({ textStyle: 'noteStrong' })}>
                {profile.provider} is unavailable.{' '}
                {canEdit ? 'Edit settings to choose a different provider.' : ''}
              </p>
            ) : null}
            {currentProvider?.isConnected === false ? (
              <p className={css({ textStyle: 'noteStrong' })}>
                {canSwitchDefault
                  ? `Connect ${currentProvider.name} to use your default, or star another model.`
                  : `Connect ${currentProvider.name} to draw with this model.`}
              </p>
            ) : null}
          </div>
        </div>
      )}
      <Disclosure open={adding} label={adding ? 'Model details' : 'Edit settings'}>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: {
              base: 'minmax(0, 1fr)',
              md: 'repeat(auto-fit,minmax(12rem,1fr))',
            },
            gap: '3',
            marginBottom: '12px',
          })}
        >
          <label className={pageStyles.field}>
            Provider
            <select
              className={pageStyles.select}
              onChange={(event) => {
                setProvider(event.target.value);
                setConnectionID(null);
                setReferences('');
              }}
              disabled={!canEdit}
              value={provider}
            >
              {selected === undefined ? (
                <option value={provider} disabled>
                  {provider} (unavailable)
                </option>
              ) : null}
              {props.settings.providers.map((offered) => (
                <option key={offered.id} value={offered.id}>
                  {offered.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset disabled={!canEdit} className={css({ display: 'contents' })}>
            <AccountPicker
              purpose="pictures"
              connectionID={connectionID}
              provider={provider}
              onPick={(id) => {
                setConnectionID(id);
              }}
            />
          </fieldset>
          <TextField
            label="Model"
            disabled={!canEdit}
            placeholder={selected?.models?.[0]?.model ?? 'Model ID'}
            hint="Enter the model ID exactly as the provider lists it."
            maxLength={200}
            autoComplete="off"
            onChange={(event) => {
              setModel(event.target.value);
            }}
            value={model}
          />
          {unlisted ? (
            <label className={pageStyles.field}>
              Picture inputs
              <select
                className={pageStyles.select}
                disabled={!canEdit}
                value={references}
                onChange={(event) => {
                  setReferences(event.target.value);
                }}
              >
                <option value="">Provider default</option>
                <option value="0">Edit only, no references</option>
                <option value="1">Edit only, up to 1 reference</option>
                <option value="2">Edit only, up to 2 references</option>
                <option value="3">Edit only, up to 3 references</option>
                <option value="4">Edit only, up to 4 references</option>
              </select>
            </label>
          ) : null}
        </div>
        <div className={pageStyles.actions}>
          <Pressable
            kind="sky"
            size="medium"
            label="Save"
            disabled={
              !canEdit || saving.isPending || selected === undefined || (removing && !isDefault)
            }
            type="submit"
          />
          {isDefault && !blocked ? (
            <p className={pageStyles.muted}>Star another model before removing this one.</p>
          ) : null}
          {!adding && !isDefault && removing ? (
            <div className={pageStyles.actions}>
              Remove {props.name}?
              <ConfirmButtons
                disabled={!canEdit || saving.isPending}
                pending={saving.isPending}
                confirmLabel="Confirm removal"
                cancelLabel="Cancel"
                onConfirm={() => {
                  const profiles = Object.fromEntries(
                    Object.entries(props.settings.profiles).filter(([key]) => key !== props.name),
                  );

                  saving.run({ profiles: buildUnpricedProfiles(profiles) });
                }}
                onCancel={() => {
                  setRemoving(false);
                }}
              />
            </div>
          ) : null}
          {!adding && !isDefault && !removing ? (
            <button
              type="button"
              className={pageStyles.button}
              disabled={!canEdit}
              onClick={() => {
                setRemoving(true);
              }}
            >
              Remove
            </button>
          ) : null}
        </div>
      </Disclosure>
      {!duplicate && isRefused ? (
        <p role="alert">Enter a model identifier and a profile name.</p>
      ) : null}
      {adding && saving.isDone ? <p role="status">Model added.</p> : null}
      <PressWait press={saving.press} />
      {saving.error === null ? null : (
        <p role="alert">{describePressError('The profile was not changed.', saving.error)}</p>
      )}
    </form>
  );
}

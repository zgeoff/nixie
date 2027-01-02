import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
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
  const [provider, setProvider] = useState(profile.provider);
  const [model, setModel] = useState(profile.model);
  const [references, setReferences] = useState(String(profile.editReferences ?? ''));

  const unlisted =
    props.settings.catalogues
      ?.find((item) => item.connectionID === connectionID && item.provider === provider)
      ?.models.some((item) => item.model === model.trim()) !== true &&
    props.settings.providers
      .find((item) => item.id === provider)
      ?.models?.some((item) => item.model === model.trim()) !== true;

  const [isRefused, setRefused] = useState(false);
  const saving = useImagesChange(props.settings);

  const runSave = () => {
    if (model.trim() === '' || duplicate || name.trim() === '') {
      setRefused(true);

      return;
    }

    saving.run({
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
      className={pageStyles.stack}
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
              backgroundColor: isDefault ? 'bright.yellow' : 'bg.slip',
              borderRadius: 'round',
              flexShrink: 0,
              width: '44px',
              height: '44px',
              fontSize: '20px',
              _hover: { borderWidth: 'thin', borderColor: 'border.slip' },
            })}
            type="button"
            aria-label={isDefault ? 'Default model' : 'Make it the default'}
            disabled={isDefault || saving.isPending}
            onClick={() => {
              saving.run({ defaultProfile: props.name });
            }}
          >
            {isDefault ? '★' : '☆'}
          </button>
          <div>
            <strong>{spec?.name ?? profile.model}</strong>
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
          </div>
        </div>
      )}
      <Disclosure open={adding} label={adding ? 'Model details' : 'Edit settings'}>
        <div className={css({ display: 'grid', gap: '3', marginBottom: '12px' })}>
          <label className={pageStyles.field}>
            Provider
            <select
              className={pageStyles.select}
              onChange={(event) => {
                setProvider(event.target.value);
                setConnectionID(null);
                setReferences('');
              }}
              value={provider}
            >
              {props.settings.providers.map((offered) => (
                <option key={offered.id} value={offered.id}>
                  {offered.name}
                </option>
              ))}
            </select>
          </label>
          <AccountPicker
            purpose="pictures"
            connectionID={connectionID}
            provider={provider}
            onPick={(id) => {
              setConnectionID(id);
            }}
          />
          <TextField
            label="Model"
            placeholder="Model ID"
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
          <button className={pageStyles.button} disabled={saving.isPending} type="submit">
            Save
          </button>
          {!adding && !isDefault && removing ? (
            <div className={pageStyles.confirmation}>
              Remove {props.name}?
              <button
                type="button"
                disabled={saving.isPending}
                onClick={() => {
                  const profiles = Object.fromEntries(
                    Object.entries(props.settings.profiles).filter(([key]) => key !== props.name),
                  );

                  saving.run({ profiles: buildUnpricedProfiles(profiles) });
                }}
              >
                Confirm removal
              </button>
              <button
                type="button"
                onClick={() => {
                  setRemoving(false);
                }}
              >
                Cancel
              </button>
            </div>
          ) : null}
          {!adding && !isDefault && !removing ? (
            <button
              type="button"
              className={pageStyles.button}
              onClick={() => {
                setRemoving(true);
              }}
            >
              Remove
            </button>
          ) : null}
        </div>
      </Disclosure>
      {duplicate ? <p role="alert">Choose a different profile name.</p> : null}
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

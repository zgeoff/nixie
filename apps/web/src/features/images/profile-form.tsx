import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { SIZES } from './constants.ts';
import { ModelFacts } from './model-facts.tsx';
import { parsePrice } from './parse-price.ts';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

export interface ProfileFormProps {
  readonly name: string;
  readonly adding?: boolean;
  readonly profile: ImagesSettings['profiles'][string];

  // Every profile, because a change sends them all.
  readonly settings: ImagesSettings;
}

const styles = {
  fields: css({ alignItems: 'flex-end', display: 'flex', flexWrap: 'wrap', gap: '3' }),
  label: css({ display: 'flex', flexDirection: 'column', fontSize: 'sm', gap: '1' }),
  field: css({
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    maxWidth: 'full',
    minHeight: '9',
    padding: '1',
  }),
  price: css({ width: '6rem' }),
};

// One profile: whom it draws with, which model, and what a picture of each size costs.
export function ProfileForm(props: ProfileFormProps): ReactNode {
  const adding = props.adding === true;
  const profile = props.profile;
  const currentProvider = props.settings.providers.find((item) => item.id === profile.provider);
  const spec = currentProvider?.models?.find((item) => item.model === profile.model);
  const [name, setName] = useState(props.name);
  const [removing, setRemoving] = useState(false);
  const duplicate = adding && Object.hasOwn(props.settings.profiles, name.trim());
  const isDefault = props.settings.defaultProfile === props.name;
  const [provider, setProvider] = useState(profile.provider);
  const [model, setModel] = useState(profile.model);
  const [references, setReferences] = useState(String(profile.editReferences ?? ''));

  const unlisted =
    props.settings.providers
      .find((item) => item.id === provider)
      ?.models?.some((item) => item.model === model.trim()) !== true;

  const [prices, setPrices] = useState<Readonly<Record<(typeof SIZES)[number]['size'], string>>>({
    '1024x1024': String(profile.dollars['1024x1024'] ?? ''),
    '1536x1024': String(profile.dollars['1536x1024'] ?? ''),
    '1024x1536': String(profile.dollars['1024x1536'] ?? ''),
  });

  const [isRefused, setRefused] = useState(false);
  const saving = useImagesChange('images.change-settings', props.settings);

  const runSave = () => {
    const square = parsePrice(prices['1024x1024']);
    const wide = parsePrice(prices['1536x1024']);
    const tall = parsePrice(prices['1024x1536']);
    const isPriced = square !== undefined && wide !== undefined && tall !== undefined;

    if (!isPriced || model.trim() === '' || duplicate || name.trim() === '') {
      setRefused(true);

      return;
    }

    const dollars = { '1024x1024': square, '1536x1024': wide, '1024x1536': tall };

    saving.run({
      profiles: {
        ...props.settings.profiles,
        [name.trim()]: {
          provider,
          model: model.trim(),
          dollars,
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
        <label className={styles.label}>
          Profile name
          <input
            className={styles.field}
            maxLength={64}
            required
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
      ) : (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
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
              dollars={profile.dollars}
            />
            <p className={pageStyles.muted}>
              {props.name}
              {isDefault ? ', the default' : ''}
            </p>
          </div>
        </div>
      )}
      <details open={adding}>
        <summary className={css({ cursor: 'pointer', fontSize: 'sm' })}>
          {adding ? 'Model details' : 'Edit settings'}
        </summary>
        <div className={styles.fields}>
          <label className={styles.label}>
            Provider
            <select
              className={styles.field}
              onChange={(event) => {
                setProvider(event.target.value);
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
          <label className={styles.label}>
            Model
            <input
              autoComplete="off"
              className={styles.field}
              onChange={(event) => {
                setModel(event.target.value);
              }}
              value={model}
            />
          </label>
          {unlisted ? (
            <label className={styles.label}>
              Picture inputs
              <select
                className={styles.field}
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
          {SIZES.map((row) => (
            <label className={styles.label} key={row.size}>
              {row.label}, dollars
              <input
                autoComplete="off"
                className={`${styles.field} ${styles.price}`}
                inputMode="decimal"
                onChange={(event) => {
                  setPrices({ ...prices, [row.size]: event.target.value });
                }}
                value={prices[row.size]}
              />
            </label>
          ))}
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

                  saving.run({ profiles });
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
      </details>
      {duplicate ? <p role="alert">Choose a different profile name.</p> : null}
      {!duplicate && isRefused ? (
        <p role="alert">
          Write a model, and a price in dollars for each size, such as 0.04. Leave a price empty
          when you don't know it.
        </p>
      ) : null}
      {adding && saving.isDone ? <p role="status">Model added.</p> : null}
      <PressWait press={saving.press} />
      {saving.error === null ? null : (
        <p role="alert">{describePressError('The profile was not changed.', saving.error)}</p>
      )}
    </form>
  );
}

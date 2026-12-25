import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { SIZES } from './constants.ts';
import { parsePrice } from './parse-price.ts';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

export interface ProfileFormProps {
  readonly name: string;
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
  const profile = props.profile;
  const isDefault = props.settings.defaultProfile === props.name;
  const [provider, setProvider] = useState(profile.provider);
  const [model, setModel] = useState(profile.model);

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

    if (!isPriced || model.trim() === '') {
      setRefused(true);

      return;
    }

    const dollars = { '1024x1024': square, '1536x1024': wide, '1024x1536': tall };

    saving.run({
      profiles: {
        ...props.settings.profiles,
        [props.name]: { provider, model: model.trim(), dollars },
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
      <p>
        {props.name}
        {isDefault ? ', the default' : ''}
      </p>
      <div className={styles.fields}>
        <label className={styles.label}>
          Provider
          <select
            className={styles.field}
            onChange={(event) => {
              setProvider(event.target.value);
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
        {isDefault ? null : (
          <button
            className={pageStyles.button}
            disabled={saving.isPending}
            onClick={() => {
              saving.run({ defaultProfile: props.name });
            }}
            type="button"
          >
            Make it the default
          </button>
        )}
      </div>
      {isRefused ? (
        <p role="alert">
          Write a model, and a price in dollars for each size, such as 0.04. Leave a price empty
          when you don't know it.
        </p>
      ) : null}
      <PressWait press={saving.press} />
      {saving.error === null ? null : (
        <p role="alert">{describePressError('The profile was not changed.', saving.error)}</p>
      )}
    </form>
  );
}

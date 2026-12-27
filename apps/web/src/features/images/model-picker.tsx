import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ModelFacts } from './model-facts.tsx';
import { ProfileForm } from './profile-form.tsx';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

interface ModelPickerProps {
  readonly settings: ImagesSettings;
}

const field = css({
  backgroundColor: 'surface',
  borderWidth: '1px',
  borderColor: 'borderStrong',
  padding: '2',
  minHeight: '9',
  maxWidth: 'full',
});

const list = css({ overflowY: 'auto', maxHeight: '26rem' });

const row = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  borderBottomWidth: '1px',
  paddingBlock: '3',
});

export function ModelPicker(props: ModelPickerProps): ReactNode {
  const settings = props.settings;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [capability, setCapability] = useState('');
  const [manual, setManual] = useState(false);
  const saving = useImagesChange('images.change-settings', settings);
  const profiles = Object.values(settings.profiles);
  const full = profiles.length >= 20;

  const matches = settings.providers.flatMap((provider) =>
    (provider.models ?? [])
      .filter(
        (model) =>
          (!filter || provider.id === filter) &&
          (capability !== 'generate' || model.generate) &&
          (capability !== 'edit' || model.edit) &&
          (capability !== 'references' || model.maxReferences > 0) &&
          [provider.name, model.name, model.model, model.description]
            .join(' ')
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
      )
      .map((model) => ({ provider, model })),
  );

  return (
    <div className={pageStyles.stack}>
      <button
        className={pageStyles.button}
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {open ? 'Close catalogue' : 'Add model'}
      </button>
      {open ? (
        <>
          <div className={pageStyles.form}>
            <input
              type="search"
              aria-label="Search models"
              placeholder="Search models"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
            />
            <select
              className={field}
              aria-label="Filter by provider"
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
              }}
            >
              <option value="">All providers</option>
              {settings.providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
            </select>
            <select
              className={field}
              aria-label="Filter by capability"
              value={capability}
              onChange={(event) => {
                setCapability(event.target.value);
              }}
            >
              <option value="">All capabilities</option>
              <option value="generate">Generate</option>
              <option value="edit">Edit</option>
              <option value="references">References</option>
            </select>
          </div>
          {full ? (
            <p role="status">Remove a model before adding another. You can keep up to 20.</p>
          ) : null}
          {matches.length === 0 ? <p>No matching models.</p> : null}
          <ul className={list}>
            {matches.map((match) => {
              const provider = match.provider;
              const model = match.model;

              const added = profiles.some(
                (item) => item.provider === provider.id && item.model === model.model,
              );

              const base = `${provider.id}-${model.model}`.slice(0, 60);
              let name = base;

              for (let index = 2; Object.hasOwn(settings.profiles, name); index += 1) {
                name = `${base}-${String(index)}`;
              }

              return (
                <li key={`${provider.id}:${model.model}`} className={row}>
                  <div>
                    <strong>{model.name}</strong>
                    <p>{model.description}</p>
                    <ModelFacts model={model} provider={provider.name} dollars={model.dollars} />
                    {provider.isConnected ? null : (
                      <p className={pageStyles.muted}>Connect {provider.name} to draw.</p>
                    )}
                  </div>
                  <button
                    className={pageStyles.button}
                    type="button"
                    disabled={saving.isPending || added || full}
                    onClick={() => {
                      saving.run({
                        profiles: {
                          ...settings.profiles,
                          [name]: {
                            provider: provider.id,
                            model: model.model,
                            dollars: model.dollars,
                          },
                        },
                      });
                    }}
                  >
                    {added ? 'Added' : 'Add'}
                  </button>
                </li>
              );
            })}
          </ul>
          <PressWait press={saving.press} />
          {saving.error === null ? null : (
            <p role="alert">{describePressError('The model was not added.', saving.error)}</p>
          )}
          <button
            className={pageStyles.button}
            type="button"
            disabled={full}
            aria-expanded={manual}
            onClick={() => {
              setManual(!manual);
            }}
          >
            Add a model manually
          </button>
          {manual && !full ? (
            <ProfileForm
              key={profiles.length}
              adding
              name=""
              settings={settings}
              profile={{
                provider: filter === '' ? (settings.providers[0]?.id ?? '') : filter,
                model: '',
                dollars: { '1024x1024': null, '1536x1024': null, '1024x1536': null },
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

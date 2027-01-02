import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildUnpricedProfiles } from './build-unpriced-profiles.ts';
import { ModelFacts } from './model-facts.tsx';
import { ProfileForm } from './profile-form.tsx';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

interface ModelPickerProps {
  readonly settings: ImagesSettings;
}

const list = css({ overflowY: 'auto', maxHeight: 'min(26rem, 60dvh)', paddingInline: '8px' });

const row = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  '& > div': { minWidth: '0' },
  _phone: { flexDirection: 'column', alignItems: 'flex-start' },
  borderBottomWidth: '1px',
  paddingBlock: '3',
});

export function ModelPicker(props: ModelPickerProps): ReactNode {
  const settings = props.settings;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [connectionID, setConnectionID] = useState<string | null>(null);
  const [capability, setCapability] = useState('');
  const [manual, setManual] = useState(false);
  const saving = useImagesChange(settings);
  const profiles = Object.values(settings.profiles);
  const full = profiles.length >= 20;
  const catalogue = settings.catalogues?.find((item) => item.connectionID === connectionID);

  const matches = settings.providers.flatMap((provider) => {
    const discovered = catalogue?.provider === provider.id ? catalogue.models : [];

    const shipped =
      provider.models?.filter((model) => !discovered.some((item) => item.model === model.model)) ??
      [];

    return [...discovered, ...shipped]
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
      .map((model) => ({ provider, model }));
  });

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
          <AccountPicker
            purpose="pictures"
            connectionID={connectionID}
            onPick={(id, provider) => {
              setConnectionID(id);
              setFilter(provider ?? '');
            }}
          />
          {catalogue?.isStale === true ? (
            <p role="alert">The last refresh failed. Check the available models before drawing.</p>
          ) : null}
          <div className={pageStyles.form}>
            <SearchField label="Search models" words={search} onSearch={setSearch} />
            <select
              className={pageStyles.select}
              aria-label="Filter by provider"
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
                setConnectionID(null);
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
              className={pageStyles.select}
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
                (item) =>
                  item.provider === provider.id &&
                  item.model === model.model &&
                  (item.connectionID ?? null) === connectionID,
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
                  <Pressable
                    kind="plain"
                    size="medium"
                    label={added ? 'Added' : 'Add'}
                    disabled={saving.isPending || added || full}
                    onClick={() => {
                      saving.run({
                        profiles: {
                          ...buildUnpricedProfiles(settings.profiles),
                          [name]: {
                            provider: provider.id,
                            ...(connectionID === null ? {} : { connectionID }),
                            model: model.model,
                          },
                        },
                      });
                    }}
                  />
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
              key={JSON.stringify([profiles.length, filter, connectionID])}
              adding
              name=""
              settings={settings}
              profile={{
                provider: filter === '' ? (settings.providers[0]?.id ?? '') : filter,
                model: '',
                ...(connectionID === null ? {} : { connectionID }),
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

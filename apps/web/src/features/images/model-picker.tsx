import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Ground } from '../../system/design/ground/ground.tsx';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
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
  readonly blocked: boolean;
  readonly settings: ImagesSettings;
}

const MAX_PROFILES = 20;
const list = css({ overflowY: 'auto', maxHeight: 'min(26rem, 60dvh)', paddingInline: '8px' });

const row = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  '& > div': { minWidth: '0' },
  '& > button': { flexShrink: 0 },
  borderColor: 'border.hairline',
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
  const expanded = open && !props.blocked;
  const saving = useImagesChange(settings);
  const profiles = Object.values(settings.profiles);
  const full = profiles.length >= MAX_PROFILES;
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
      <div className={pageStyles.rowHeader}>
        <ListHeading
          title="Models"
          detail={`${String(profiles.length)} of ${String(MAX_PROFILES)}`}
        />
        {settings.providers.length > 0 ? (
          <Pressable
            kind={expanded ? 'plain' : 'sky'}
            icon={expanded ? 'close' : 'add'}
            size="medium"
            disabled={props.blocked}
            aria-expanded={expanded}
            label={expanded ? 'Close catalogue' : 'Add model'}
            onClick={() => {
              setOpen(!open);
            }}
          />
        ) : null}
      </div>
      <p className={pageStyles.muted}>
        {props.blocked ? null : 'Star the model to use when you don’t specify one. '}Prices are
        estimates per picture in US dollars. Pictures over 8 MiB are reduced to fit the library.
      </p>
      <Ground />
      {expanded && settings.providers.length > 0 ? (
        <div
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '3',
            backgroundColor: 'bg.card',
            borderRadius: '2xl',
            padding: { base: '2', md: '4' },
            borderWidth: 'thin',
            borderColor: 'border.card',
          })}
        >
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
          <div
            className={css({
              display: 'grid',
              gap: '2',
              alignItems: 'center',
              gridTemplateColumns: {
                base: 'repeat(2, minmax(0,1fr))',
                md: 'minmax(0, 1.6fr) repeat(2, minmax(0,1fr))',
              },
              '& > div:first-child': { gridColumn: { base: '1 / -1', md: 'auto' } },
            })}
          >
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
            <p role="status">
              Remove a model before adding another. You can keep up to {MAX_PROFILES}.
            </p>
          ) : null}
          <div className={pageStyles.rowHeader}>
            <p role="status" className={pageStyles.muted}>
              {matches.length === 0
                ? 'No matching models.'
                : `${String(matches.length)} ${matches.length === 1 ? 'model' : 'models'}`}
            </p>
            <button
              className={pageStyles.button}
              type="button"
              disabled={full}
              aria-expanded={manual && !full}
              onClick={() => {
                setManual(!manual);
              }}
            >
              {manual && !full ? 'Close manual entry' : 'Add a model manually'}
            </button>
          </div>
          {manual && !full ? (
            <ProfileForm
              key={JSON.stringify([profiles.length, filter, connectionID])}
              missingProfiles={0}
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
          {matches.length === 0 && (search || filter || capability) ? (
            <button
              className={pageStyles.button}
              type="button"
              onClick={() => {
                setSearch('');
                setFilter('');
                setConnectionID(null);
                setCapability('');
              }}
            >
              Clear search and filters
            </button>
          ) : null}
          <ul aria-label="Model catalogue" className={list}>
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
                <li
                  aria-label={`${model.name} from ${provider.name}`}
                  key={`${provider.id}:${model.model}`}
                  className={row}
                >
                  <div>
                    <strong className={css({ textStyle: 'panelTitle' })}>{model.name}</strong>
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
                        ...(profiles.length === 0 ? { defaultProfile: name } : {}),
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
        </div>
      ) : null}
    </div>
  );
}

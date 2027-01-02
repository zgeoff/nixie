import {
  Dialog,
  Inline,
  List,
  Notice,
  Pressable,
  Row,
  SearchField,
  SearchToolbar,
  Select,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
import { buildUnpricedProfiles } from './build-unpriced-profiles.ts';
import { MAX_PROFILES } from './constants.ts';
import { ModelFacts } from './model-facts.tsx';
import { ModelSizes } from './model-sizes.tsx';
import { SavingStatus } from './saving-status.tsx';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

interface ModelPickerProps {
  readonly settings: ImagesSettings;
  readonly onClose: () => void;

  // opens the form for a model that the catalogue lacks
  readonly onManual: () => void;
}

// The models that an account or a provider lists, each one press from the settings.
export function ModelPicker(props: ModelPickerProps): ReactNode {
  const settings = props.settings;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [connectionID, setConnectionID] = useState<string | null>(null);
  const [capability, setCapability] = useState('');
  const saving = useImagesChange(settings);
  const profiles = Object.values(settings.profiles);
  const isFull = profiles.length >= MAX_PROFILES;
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

  const isFiltered = search !== '' || filter !== '' || capability !== '';

  return (
    <Dialog
      footer={
        <>
          <Pressable
            disabled={isFull}
            kind="plain"
            label="Add by hand"
            onClick={props.onManual}
            size="medium"
          />
          <Pressable
            disabled={saving.isBusy}
            kind="plain"
            label="Close"
            onClick={props.onClose}
            size="medium"
          />
        </>
      }
      heading="Add a model"
      onDismiss={saving.isBusy ? null : props.onClose}
      size="wide"
    >
      <AccountPicker
        connectionID={connectionID}
        onPick={(id, provider) => {
          setConnectionID(id);
          setFilter(provider ?? '');
        }}
        purpose="pictures"
      />
      {catalogue?.isStale === true ? (
        <Notice tone="yellow">nixie could not read the newest list, so this one may be old.</Notice>
      ) : null}
      {isFull ? (
        <Notice tone="yellow">
          You have {MAX_PROFILES} models, which is the most. Remove one to add another.
        </Notice>
      ) : null}
      <SearchToolbar
        onClear={
          isFiltered
            ? () => {
                setSearch('');
                setFilter('');
                setConnectionID(null);
                setCapability('');
              }
            : undefined
        }
        search={<SearchField label="Search models" onSearch={setSearch} words={search} />}
      >
        <Select
          label="Filter by provider"
          labelPlacement="hidden"
          onChange={(event) => {
            setFilter(event.target.value);
            setConnectionID(null);
          }}
          value={filter}
        >
          <option value="">All providers</option>
          {settings.providers.map((provider) => (
            <option key={provider.id} value={provider.id}>
              {provider.name}
            </option>
          ))}
        </Select>
        <Select
          label="Filter by capability"
          labelPlacement="hidden"
          onChange={(event) => {
            setCapability(event.target.value);
          }}
          value={capability}
        >
          <option value="">All capabilities</option>
          <option value="generate">Generate</option>
          <option value="edit">Edit</option>
          <option value="references">References</option>
        </Select>
      </SearchToolbar>
      <Inline>
        <p role="status">
          {matches.length === 0
            ? 'No matching models.'
            : `${String(matches.length)} ${matches.length === 1 ? 'model' : 'models'}`}
        </p>
        <SavingStatus saving={saving}>The model was not added.</SavingStatus>
      </Inline>
      <List aria-label="Model catalogue">
        {matches.map((match) => {
          const model = match.model;
          const provider = match.provider;

          const isAdded = profiles.some(
            (item) =>
              item.provider === provider.id &&
              item.model === model.model &&
              (item.connectionID ?? null) === connectionID,
          );

          return (
            <Row
              aria-label={`${model.name} from ${provider.name}`}
              end={
                <Pressable
                  disabled={saving.isPending || isAdded || isFull}
                  kind="plain"
                  label={isAdded ? 'Added' : 'Add'}
                  onClick={() => {
                    const name = suggestName(settings, `${provider.id}-${model.model}`);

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
                  size="medium"
                />
              }
              facts={
                <>
                  <p>{model.description}</p>
                  <ModelFacts dollars={model.dollars} model={model} provider={provider.name} />
                  {provider.isConnected ? null : <p>Connect {provider.name} to draw.</p>}
                </>
              }
              key={`${provider.id}:${model.model}`}
              title={model.name}
            >
              <ModelSizes model={model} />
            </Row>
          );
        })}
      </List>
    </Dialog>
  );
}

function suggestName(settings: ImagesSettings, text: string): string {
  const base = text.slice(0, 60);
  let name = base;

  for (let index = 2; Object.hasOwn(settings.profiles, name); index += 1) {
    name = `${base}-${String(index)}`;
  }

  return name;
}

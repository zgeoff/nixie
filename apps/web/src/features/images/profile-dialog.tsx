import { FieldGrid, FormDialog, Select, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
import { buildUnpricedProfiles } from './build-unpriced-profiles.ts';
import { findImageModel } from './find-image-model.ts';
import { ModelFacts } from './model-facts.tsx';
import { ModelSizes } from './model-sizes.tsx';
import { SavingStatus } from './saving-status.tsx';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

interface ProfileDialogProps {
  // null adds one
  readonly name: string | null;
  readonly profile: ImagesSettings['profiles'][string];

  // Every profile, because a change sends them all.
  readonly settings: ImagesSettings;
  readonly onClose: () => void;
}

// Edits one model to draw with. nixie takes its price from the provider, so the price is only shown.
export function ProfileDialog(props: ProfileDialogProps): ReactNode {
  const profile = props.profile;
  const settings = props.settings;
  const isAdding = props.name === null;
  const [name, setName] = useState(props.name ?? '');
  const [provider, setProvider] = useState(profile.provider);
  const [connectionID, setConnectionID] = useState(profile.connectionID ?? null);
  const [model, setModel] = useState(profile.model);
  const [references, setReferences] = useState(String(profile.editReferences ?? ''));
  const saving = useImagesChange(settings);
  const selected = settings.providers.find((item) => item.id === provider);
  const isTaken = isAdding && Object.hasOwn(settings.profiles, name.trim());

  const found = findImageModel(settings, {
    provider,
    model: model.trim(),
    ...(connectionID === null ? {} : { connectionID }),
  });

  return (
    <FormDialog
      canSubmit={
        !saving.isPending &&
        selected !== undefined &&
        !isTaken &&
        name.trim() !== '' &&
        model.trim() !== ''
      }
      heading={isAdding ? 'Add a model by hand' : `Edit ${name}`}
      isPending={saving.isBusy}
      onClose={props.onClose}
      onSubmit={() => {
        saving.run(
          {
            ...(Object.keys(settings.profiles).length === 0 ? { defaultProfile: name.trim() } : {}),
            profiles: {
              ...buildUnpricedProfiles(settings.profiles),
              [name.trim()]: {
                provider,
                ...(connectionID === null ? {} : { connectionID }),
                model: model.trim(),
                ...(found === undefined && references !== ''
                  ? { editReferences: Number(references) }
                  : {}),
              },
            },
          },
          { onSuccess: props.onClose },
        );
      }}
      status={<SavingStatus saving={saving}>The model was not saved.</SavingStatus>}
      submitLabel="Save"
    >
      {isAdding ? (
        <TextField
          error={isTaken ? 'You already have a model with this name.' : undefined}
          hint="What you call it when you ask for a picture."
          label="Name"
          maxLength={64}
          onChange={(event) => {
            setName(event.target.value);
          }}
          placeholder="Draft illustrations"
          required
          value={name}
        />
      ) : null}
      <FieldGrid>
        <Select
          label="Provider"
          missingOption={
            selected === undefined
              ? { label: `${provider} (unavailable)`, value: provider }
              : undefined
          }
          onChange={(event) => {
            setProvider(event.target.value);
            setConnectionID(null);
            setReferences('');
          }}
          value={provider}
        >
          {settings.providers.map((offered) => (
            <option key={offered.id} value={offered.id}>
              {offered.name}
            </option>
          ))}
        </Select>
        <AccountPicker
          connectionID={connectionID}
          onPick={(id) => {
            setConnectionID(id);
          }}
          provider={provider}
          purpose="pictures"
        />
        <TextField
          autoComplete="off"
          hint="The model ID, as the provider writes it."
          label="Model"
          maxLength={200}
          onChange={(event) => {
            setModel(event.target.value);
          }}
          placeholder={selected?.models?.[0]?.model ?? 'Model ID'}
          value={model}
        />
        {found === undefined ? (
          <Select
            label="Picture inputs"
            onChange={(event) => {
              setReferences(event.target.value);
            }}
            value={references}
          >
            <option value="">Provider default</option>
            <option value="0">Edit only, no references</option>
            <option value="1">Edit only, up to 1 reference</option>
            <option value="2">Edit only, up to 2 references</option>
            <option value="3">Edit only, up to 3 references</option>
            <option value="4">Edit only, up to 4 references</option>
          </Select>
        ) : null}
      </FieldGrid>
      <ModelFacts
        dollars={
          found?.dollars ??
          (model.trim() === profile.model && provider === profile.provider
            ? profile.dollars
            : undefined)
        }
        model={found}
        provider={selected?.name ?? provider}
      />
      <ModelSizes model={found} />
    </FormDialog>
  );
}

import { ActionMenu, Badge, ConfirmDialog, Pressable, Row } from '@heynixie/design-system';
import type { ReactNode, RefObject } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { buildUnpricedProfiles } from './build-unpriced-profiles.ts';
import { findImageModel } from './find-image-model.ts';
import { ModelFacts } from './model-facts.tsx';
import { ProfileDialog } from './profile-dialog.tsx';
import { SavingStatus } from './saving-status.tsx';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

interface ProfileRowProps {
  readonly name: string;
  readonly missingProfiles: number;
  readonly profile: ImagesSettings['profiles'][string];

  // Every profile, because a change sends them all.
  readonly settings: ImagesSettings;

  // takes the focus once the row is gone
  readonly addRef: RefObject<HTMLButtonElement | null>;
}

// One model to draw with: whom it draws with, and what a picture costs.
export function ProfileRow(props: ProfileRowProps): ReactNode {
  const name = props.name;
  const profile = props.profile;
  const settings = props.settings;
  const [open, setOpen] = useState<'edit' | 'remove' | null>(null);
  const saving = useImagesChange(settings);
  const provider = settings.providers.find((item) => item.id === profile.provider);
  const model = findImageModel(settings, profile);
  const isDefault = settings.defaultProfile === name;
  const isBlocked = props.missingProfiles > 0;

  const canEdit =
    !isBlocked ||
    (props.missingProfiles === 1 && provider === undefined && settings.providers.length > 0);

  const canSwitchDefault =
    !isBlocked &&
    isDefault &&
    Object.values(settings.profiles).some((other) =>
      settings.providers.some((item) => item.id === other.provider && item.isConnected),
    );

  const close = () => {
    setOpen(null);
  };

  return (
    <Row
      aria-label={name}
      end={
        <>
          <Pressable
            aria-label={`Edit ${name}`}
            disabled={!canEdit}
            kind="plain"
            label="Edit"
            onClick={() => {
              setOpen('edit');
            }}
            size="small"
          />
          {isDefault ? null : (
            <ActionMenu
              items={[
                {
                  label: 'Make it the default',
                  disabled: isBlocked || saving.isPending,
                  onSelect: () => {
                    saving.run({ defaultProfile: name });
                  },
                },
                {
                  label: 'Remove',
                  disabled: !canEdit,
                  onSelect: () => {
                    setOpen('remove');
                  },
                },
              ]}
              label={`Actions for ${name}`}
            />
          )}
        </>
      }
      facts={
        <>
          <p>{model?.name ?? profile.model}</p>
          <ModelFacts
            dollars={profile.dollars ?? model?.dollars}
            editReferences={profile.editReferences}
            model={model}
            provider={provider?.name ?? profile.provider}
          />
          {provider === undefined ? (
            <p>
              {profile.provider} is unavailable.
              {canEdit ? ' Edit it to choose another provider.' : ''}
            </p>
          ) : null}
          {provider?.isConnected === false ? (
            <p>
              {canSwitchDefault
                ? `No ${provider.name} account can draw. Allow pictures for one, or make another model the default.`
                : `No ${provider.name} account can draw. Allow pictures for one to draw with this model.`}
            </p>
          ) : null}
        </>
      }
      mark={
        <>
          {isDefault ? <Badge tone="plain">Default</Badge> : null}
          {provider !== undefined && profile.connectionID === undefined ? (
            <Badge tone="pink">Needs an account</Badge>
          ) : null}
        </>
      }
      title={name}
      titleLevel={3}
    >
      {open === null && (saving.press.state !== 'idle' || saving.error !== null) ? (
        <>
          <PressWait press={saving.press} />
          <PressError error={saving.error}>The default did not change.</PressError>
        </>
      ) : null}
      {open === 'edit' ? (
        <ProfileDialog name={name} onClose={close} profile={profile} settings={settings} />
      ) : null}
      {open === 'remove' ? (
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Remove"
          heading={`Remove ${name}?`}
          isDisabled={saving.isPending}
          isPending={saving.isBusy}
          onCancel={close}
          onConfirm={() => {
            const profiles = Object.fromEntries(
              Object.entries(settings.profiles).filter(([key]) => key !== name),
            );

            saving.run({ profiles: buildUnpricedProfiles(profiles) });
          }}
          returnFocusTo={props.addRef}
          status={<SavingStatus saving={saving}>The model was not removed.</SavingStatus>}
        >
          The assistant can no longer draw with it. The pictures it drew stay.
        </ConfirmDialog>
      ) : null}
    </Row>
  );
}

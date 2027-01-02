import {
  ActionMenu,
  Badge,
  ConfirmDialog,
  Inline,
  Pressable,
  Section,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { PressFeedback } from './press-feedback.tsx';
import type { ModelsRead } from './types.ts';
import { useModelsChange } from './use-models-change.ts';

interface RequestCopiesProps {
  readonly copies: NonNullable<ModelsRead['copies']>;
}

const HOURS_IN_DAY = 24;

// Turns the copies of model requests on, for a day or for good, and off, and deletes the ones there are.
export function RequestCopies(props: RequestCopiesProps): ReactNode {
  const copies = props.copies;
  const [isOpen, setOpen] = useState(false);

  const saving = useModelsChange('models.keep-copies', copies, () => {
    setOpen(false);
  });

  const deletes = copies.isOn ? 'Stop and delete the copies' : 'Delete the copies';

  const buttons = [
    { label: 'Keep for 24 hours', forHours: HOURS_IN_DAY, isShown: true },
    {
      label: 'Always keep',
      forHours: 'always',
      isShown: !copies.isOn || copies.untilMs !== null,
    },
    { label: 'Stop', forHours: null, isShown: copies.isOn },
  ] as const;

  const feedback = (
    <PressFeedback error={saving.error} press={saving.press} waiting="The change">
      The copies did not change.
    </PressFeedback>
  );

  return (
    <Section
      actions={
        <ActionMenu
          items={[
            {
              label: deletes,
              disabled: saving.isPending,
              onSelect: () => {
                setOpen(true);
              },
            },
          ]}
          label="Request copy actions"
        />
      }
      detail="Keep each request to a model, so you can download it from the conversation. Stopping leaves the saved copies."
      title="Copies of requests"
    >
      <Inline gap="tight">
        <Badge tone={copies.isOn ? 'sky' : 'plain'}>{copies.isOn ? 'On' : 'Off'}</Badge>
        {copies.isOn && copies.untilMs !== null ? (
          <span>
            Until <ShownTime atMs={copies.untilMs} />
          </span>
        ) : null}
      </Inline>
      <Inline gap="tight">
        {buttons
          .filter((button) => button.isShown)
          .map((button) => (
            <Pressable
              disabled={saving.isPending}
              key={button.label}
              kind="plain"
              label={button.label}
              onClick={() => {
                saving.mutate({ forHours: button.forHours });
              }}
              size="medium"
            />
          ))}
      </Inline>
      {isOpen ? (
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Delete"
          heading={`${deletes}?`}
          isDisabled={saving.isPending}
          isPending={saving.isBusy}
          onCancel={() => {
            setOpen(false);
          }}
          onConfirm={() => {
            saving.mutate({ forHours: null, drop: true });
          }}
          status={feedback}
        >
          This deletes every saved request.
          {copies.isOn ? ' nixie also stops saving new ones.' : null}
        </ConfirmDialog>
      ) : (
        feedback
      )}
    </Section>
  );
}

import { ConfirmDialog, Dialog, ErrorNote, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePlaceError } from './describe-place-error.ts';
import { PlaceEditor } from './place-editor.tsx';
import type { ListedPlace } from './types.ts';
import { usePlaceChange } from './use-place-change.ts';
import type { PlaceChange } from './use-place-change.ts';

interface PlaceDialogProps {
  readonly mode: 'edit' | 'remove';
  readonly place: ListedPlace;
  readonly placeID: string;

  // whether nixie would take no change now
  readonly isOff: boolean;
  readonly onClose: () => void;
}

// Edits or removes one place, as the list showed it when this opened. Once the list shows something
// else, it offers only to close.
export function PlaceDialog(props: PlaceDialogProps): ReactNode {
  const place = props.place;
  const placeID = props.placeID;
  const [original] = useState(place);
  const changing = usePlaceChange(place);
  const change = changing.change;
  const presses = changing.presses;
  const isOff = props.isOff || change.isPending;
  const isPending = change.isPending && presses.every((press) => press.openSheet === null);

  const stale =
    !change.isPending &&
    (original.name !== place.name ||
      original.place !== place.place ||
      original.level !== place.level);

  const writeChange = (next: PlaceChange) => {
    if (!isOff && !stale) {
      change.mutate(next, { onSuccess: props.onClose });
    }
  };

  const status = (
    <>
      {presses.map((press) => (
        <PressWait key={press.name} press={press} />
      ))}
      {change.isError ? (
        <ErrorNote>{describePlaceError(formatLead(change.variables), change.error)}</ErrorNote>
      ) : null}
    </>
  );

  if (stale) {
    return (
      <Dialog
        footer={<Pressable kind="plain" label="Close" onClick={props.onClose} size="medium" />}
        heading={props.mode === 'edit' ? 'Edit place' : 'Remove this place?'}
        onDismiss={props.onClose}
        status={status}
      >
        <p role="alert">This place changed. Close and reopen it to see the latest details.</p>
      </Dialog>
    );
  }

  if (props.mode === 'edit') {
    return original.place === null || original.level === 'yours' ? null : (
      <PlaceEditor
        destination={original.place}
        isOff={isOff}
        isPending={isPending}
        isSite={place.kind === 'site'}
        level={original.level}
        name={original.name}
        onClose={props.onClose}
        onSave={writeChange}
        placeID={placeID}
        status={status}
      />
    );
  }

  return (
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel="Remove place"
      heading="Remove this place?"
      isDisabled={isOff}
      isPending={isPending}
      onCancel={props.onClose}
      onConfirm={() => {
        const next: PlaceChange =
          original.level === 'blocked'
            ? { kind: 'lift', placeID, becomes: 'removed' }
            : { kind: 'remove', placeID };

        writeChange(next);
      }}
      status={status}
    >
      <p>
        <strong>{original.place ?? `Unreadable record ${placeID}`}</strong>
      </p>
      <p>
        {original.level === 'blocked'
          ? 'Removing this place lifts the block. Use your passkey to confirm.'
          : 'This place will no longer count as known. Other rules can still allow contact.'}
      </p>
    </ConfirmDialog>
  );
}

function formatLead(change: PlaceChange): string {
  return match(change)
    .with({ kind: 'block' }, () => 'The place was not blocked.')
    .with({ kind: 'lift', becomes: 'known' }, () => 'The place is still blocked.')
    .with({ kind: 'lift' }, () => 'The place was not removed, and is still blocked.')
    .with({ kind: 'remove' }, () => 'The place was not removed.')
    .with({ kind: 'rename' }, () => 'The name did not change.')
    .exhaustive();
}

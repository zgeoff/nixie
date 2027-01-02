import type { ReactNode } from 'react';
import { useState } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NAME_LIMIT } from './constants.ts';
import { PlaceLevel } from './place-level.tsx';
import type { Level } from './place-level.tsx';
import type { PlaceChange } from './use-place-change.ts';

interface PlaceEditorProps {
  readonly placeID: string;
  readonly destination: string;
  readonly name: string | null;
  readonly level: Level;
  readonly isSite: boolean;
  readonly isOff: boolean;
  readonly pending: boolean;
  readonly onSave: (change: PlaceChange) => void;
  readonly onClosed: () => void;
}

export function PlaceEditor(props: PlaceEditorProps): ReactNode {
  const [name, setName] = useState(props.name ?? '');
  const [level, setLevel] = useState(props.level);
  const nextName = name.trim() === '' ? null : name.trim();
  const renamed = nextName !== props.name;
  const switched = level !== props.level;

  // Rename and status are separate operations. Never submit a pair that could half succeed.
  const disabled = props.isOff || renamed === switched;
  const placeID = props.placeID;

  return (
    <form
      aria-label="Edit place"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (disabled) {
          return;
        }

        if (renamed) {
          props.onSave({ kind: 'rename', placeID, name: nextName });

          return;
        }

        const next: PlaceChange =
          level === 'blocked'
            ? { kind: 'block', place: props.destination }
            : { kind: 'lift', placeID, becomes: 'known' };

        props.onSave(next);
      }}
    >
      <TextField
        label="Destination"
        readOnly
        value={props.destination}
        hint="For another address, add a new place."
      />
      <TextField
        label="Name"
        data-dialog-focus=""
        disabled={props.isOff || switched}
        autoComplete="off"
        maxLength={NAME_LIMIT}
        onChange={(event) => {
          setName(event.target.value);
        }}
        placeholder="Leave empty for no name"
        value={name}
      />
      <PlaceLevel value={level} disabled={props.isOff || renamed} onChange={setLevel} />
      <p className={pageStyles.muted}>Save changes to the name and status separately.</p>
      {switched && level === 'known' ? <p>Use your passkey to lift the block.</p> : null}
      {switched && level === 'blocked' && props.isSite ? (
        <p>Blocking a site also blocks its subdomains unless it’s a public suffix.</p>
      ) : null}
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="medium"
          disabled={disabled}
          label={props.pending ? 'Saving…' : 'Save'}
          type="submit"
        />
        <Pressable
          kind="plain"
          size="medium"
          disabled={props.pending}
          label="Cancel"
          type="button"
          onClick={props.onClosed}
        />
      </div>
    </form>
  );
}

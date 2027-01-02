import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NAME_LIMIT } from './constants.ts';

export interface PlaceNameFormProps {
  readonly name: string | null;
  readonly isOff: boolean;

  // told null for no name
  readonly onName: (name: string | null) => void;
  readonly onClosed: () => void;
}

export function PlaceNameForm(props: PlaceNameFormProps): ReactNode {
  const [name, setName] = useState(props.name ?? '');
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    field.current?.focus();
  }, []);

  const words = name.trim();

  return (
    <form
      aria-label="Name this place"
      className={pageStyles.form}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          props.onClosed();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();

        const next = words === '' ? null : words;

        if (next === props.name) {
          props.onClosed();
        } else {
          props.onName(next);
        }
      }}
    >
      <TextField
        label="Name"
        ref={field}
        disabled={props.isOff}
        autoComplete="off"
        maxLength={NAME_LIMIT}
        onChange={(event) => {
          setName(event.target.value);
        }}
        placeholder="Leave empty for no name"
        value={name}
      />
      <button className={pageStyles.button} disabled={props.isOff} type="submit">
        Save
      </button>
      <button className={pageStyles.button} onClick={props.onClosed} type="button">
        Cancel
      </button>
    </form>
  );
}

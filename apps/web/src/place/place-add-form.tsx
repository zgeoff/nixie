import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../styled-system/css';

type AddLevel = 'blocked' | 'known' | 'read' | 'act';

export interface PlaceDraft {
  readonly place: string;
  readonly trust: AddLevel;
  readonly name: string | undefined;
}

export interface PlaceAddFormProps {
  readonly isDisabled: boolean;
  readonly onAdd: (draft: PlaceDraft, onDone: () => void) => void;
}

const form = css({
  alignItems: 'flex-end',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  marginBlock: '4',
});

const field = css({ display: 'flex', flexDirection: 'column', gap: '1' });

export function PlaceAddForm(props: PlaceAddFormProps): ReactNode {
  const [place, setPlace] = useState('');
  const [trust, setTrust] = useState<AddLevel>('known');
  const [name, setName] = useState('');

  return (
    <form
      aria-label="Add a place"
      className={form}
      onSubmit={(event) => {
        event.preventDefault();

        props.onAdd({ place, trust, name: name === '' ? undefined : name }, () => {
          setPlace('');
          setName('');
        });
      }}
    >
      <label className={field}>
        Place
        <input
          onChange={(event) => {
            setPlace(event.target.value);
          }}
          placeholder="example.org, *.example.org, @example.org or sam@example.org"
          required
          size={40}
          value={place}
        />
      </label>
      <label className={field}>
        Level
        <select
          onChange={(event) => {
            setTrust(readAddLevel(event.target.value));
          }}
          value={trust}
        >
          <option value="blocked">Blocked</option>
          <option value="known">Known</option>
          <option value="read">Read</option>
          <option value="act">Act</option>
        </select>
      </label>
      <label className={field}>
        Name
        <input
          onChange={(event) => {
            setName(event.target.value);
          }}
          value={name}
        />
      </label>
      <button disabled={props.isDisabled} type="submit">
        Add place
      </button>
    </form>
  );
}

function readAddLevel(value: string): AddLevel {
  return value === 'blocked' || value === 'read' || value === 'act' ? value : 'known';
}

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

const levelChoices = [
  { value: 'blocked', label: 'Blocked' },
  { value: 'known', label: 'Known' },
  { value: 'read', label: 'Read' },
  { value: 'act', label: 'Act' },
] as const;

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
      <div aria-label="Level" className={field} role="radiogroup">
        Level
        <span className={css({ display: 'flex', gap: '2' })}>
          {levelChoices.map((choice) => (
            <label
              className={css({ alignItems: 'center', display: 'flex', gap: '1' })}
              key={choice.value}
            >
              <input
                aria-label={`Add at ${choice.label}`}
                checked={trust === choice.value}
                name="add-level"
                onChange={() => {
                  setTrust(choice.value);
                }}
                type="radio"
              />
              {choice.label}
            </label>
          ))}
        </span>
      </div>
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

import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';

interface CustomPlaceProps {
  readonly selected: readonly string[];
  readonly onChange: (next: string) => void;
}

const kinds = [
  { name: 'host', label: 'Host', example: 'nursery.example' },
  { name: 'address', label: 'Email address', example: 'orders@nursery.example' },
  { name: 'origin', label: 'Origin', example: 'https://nursery.example' },
  { name: 'payment-frame', label: 'Payment frame', example: 'https://pay.example' },
];

export function CustomPlace(props: CustomPlaceProps): ReactNode {
  const [kind, setKind] = useState('host');
  const [target, setTarget] = useState('');
  const place = `${kind} ${target.trim()}`;
  const canAdd = target.trim() !== '' && !props.selected.includes(place);

  const add = () => {
    if (canAdd) {
      props.onChange([...props.selected, place].join('\n'));

      setTarget('');
    }
  };

  return (
    <Disclosure label="Add another place">
      <div
        className={css({
          paddingTop: '2',
          display: 'flex',
          gap: '2',
          alignItems: 'center',
          flexWrap: 'wrap',
          '& input': { flex: '1 1 12rem', minWidth: '0' },
        })}
      >
        <select
          aria-label="Kind of place"
          value={kind}
          onChange={(event) => {
            setKind(event.currentTarget.value);
          }}
        >
          {kinds.map((item) => (
            <option key={item.name} value={item.name}>
              {item.label}
            </option>
          ))}
        </select>
        <input
          aria-label="Destination"
          placeholder={kinds.find((item) => item.name === kind)?.example}
          value={target}
          onChange={(event) => {
            setTarget(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();

              add();
            }
          }}
        />
        <Pressable kind="plain" size="small" label="Add place" disabled={!canAdd} onClick={add} />
      </div>
    </Disclosure>
  );
}

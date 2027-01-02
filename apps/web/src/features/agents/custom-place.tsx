import {
  Disclosure,
  FieldGrid,
  Pressable,
  Select,
  Stack,
  TextField,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';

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
      <Stack>
        <FieldGrid>
          <Select
            label="Kind of place"
            onChange={(event) => {
              setKind(event.currentTarget.value);
            }}
            value={kind}
          >
            {kinds.map((item) => (
              <option key={item.name} value={item.name}>
                {item.label}
              </option>
            ))}
          </Select>
          <TextField
            label="Destination"
            onChange={(event) => {
              setTarget(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();

                add();
              }
            }}
            placeholder={kinds.find((item) => item.name === kind)?.example}
            value={target}
          />
        </FieldGrid>
        <div>
          <Pressable disabled={!canAdd} kind="plain" label="Add place" onClick={add} size="small" />
        </div>
      </Stack>
    </Disclosure>
  );
}

import { FieldGrid, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { RatesDraft } from './types.ts';

interface RateFieldsProps {
  // what the prices are for, such as: Long prompts
  readonly name: string;
  readonly rates: RatesDraft;
  readonly onChange: (rates: RatesDraft) => void;
}

const FIELDS = [
  ['input', 'Input'],
  ['output', 'Output'],
  ['cachedInput', 'Read from the cache'],
  ['cacheWrite', 'Write to the cache'],
  ['cacheWrite1h', 'Write to the cache for an hour'],
] as const;

// What a model costs, in dollars for a million tokens of each kind.
export function RateFields(props: RateFieldsProps): ReactNode {
  return (
    <div aria-label={`${props.name}, in dollars per million tokens`} role="group">
      <FieldGrid>
        {FIELDS.map(([name, label]) => (
          <TextField
            inputMode="decimal"
            key={name}
            label={label}
            onChange={(event) => {
              props.onChange({ ...props.rates, [name]: event.target.value });
            }}
            placeholder="0.00"
            value={props.rates[name]}
          />
        ))}
      </FieldGrid>
    </div>
  );
}

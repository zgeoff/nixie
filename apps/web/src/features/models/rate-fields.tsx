import type { ReactNode } from 'react';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { fieldStyles } from './field-styles.ts';
import type { RatesDraft } from './types.ts';

export interface RateFieldsProps {
  readonly legend: string;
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
    <fieldset className={pageStyles.stack}>
      <legend>{props.legend}</legend>
      <div className={fieldStyles.rates}>
        {FIELDS.map(([name, label]) => (
          <TextField
            key={name}
            label={label}
            placeholder="0.00"
            inputMode="decimal"
            onChange={(event) => {
              props.onChange({ ...props.rates, [name]: event.target.value });
            }}
            type="text"
            value={props.rates[name]}
          />
        ))}
      </div>
    </fieldset>
  );
}

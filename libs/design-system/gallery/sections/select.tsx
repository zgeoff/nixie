import { useState } from 'react';
import { css } from '../../src/css.ts';
import { Select } from '../../src/index.ts';

const stack = css({ display: 'flex', flexDirection: 'column', gap: '4', minWidth: '0' });

export default function SelectSection() {
  const [soil, setSoil] = useState('peat');

  const options = (
    <>
      <option value="clay">Clay</option>
      <option value="loam">Loam</option>
      <option value="sand">Sand with a little of last year's compost</option>
    </>
  );

  return (
    <div className={stack}>
      <Select
        hint="The bag says which."
        label="Soil"
        missingOption={{ label: 'Peat, no longer offered', value: 'peat' }}
        onChange={(event) => {
          setSoil(event.target.value);
        }}
        value={soil}
      >
        {options}
      </Select>
      <Select error="Choose a soil that drains." label="Soil for the herbs">
        {options}
      </Select>
      <Select label="Show" labelPlacement="side">
        {options}
      </Select>
      <div>
        <Select label="Order" labelPlacement="hidden">
          {options}
        </Select>
      </div>
      <Select disabled label="Soil you can't change">
        {options}
      </Select>
    </div>
  );
}

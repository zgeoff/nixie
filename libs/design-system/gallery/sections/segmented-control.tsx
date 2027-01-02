import { useState } from 'react';
import { css } from '../../src/css.ts';
import { SegmentedControl } from '../../src/index.ts';

const options = [
  { label: 'Sun', value: 'sun' },
  { label: 'Half shade', value: 'half' },
  { label: 'Shade', value: 'shade' },
];

const beds = [
  { label: 'All 12', value: 'all' },
  { label: 'Sunny 9', value: 'sunny' },
  { label: 'Wet 2', value: 'wet' },
  { label: 'Empty 1', value: 'empty' },
];

const stack = css({ display: 'flex', flexDirection: 'column', gap: '4', minWidth: '0' });

export default function SegmentedControlSection() {
  const [light, setLight] = useState('half');
  const [bed, setBed] = useState('all');

  return (
    <div className={stack}>
      <SegmentedControl label="Light" onChange={setLight} options={options} value={light} />
      <SegmentedControl label="Beds to show" onChange={setBed} options={beds} value={bed} />
      <SegmentedControl
        isDisabled
        label="Light you can't change"
        onChange={setLight}
        options={options}
        value={light}
      />
    </div>
  );
}

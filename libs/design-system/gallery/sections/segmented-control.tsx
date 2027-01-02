import { useState } from 'react';
import { css } from '../../src/css.ts';
import { SegmentedControl } from '../../src/index.ts';

const options = [
  { label: 'Sun', value: 'sun' },
  { label: 'Half shade', value: 'half' },
  { label: 'Shade', value: 'shade' },
];

const stack = css({ display: 'flex', flexDirection: 'column', gap: '4', minWidth: '0' });

export default function SegmentedControlSection() {
  const [light, setLight] = useState('half');

  return (
    <div className={stack}>
      <SegmentedControl label="Light" onChange={setLight} options={options} value={light} />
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

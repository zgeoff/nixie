import type { ReactNode } from 'react';
import { useState } from 'react';
import { SegmentedControl } from '../../src/index.ts';

export default function SegmentedControlSection(): ReactNode {
  const [value, setValue] = useState('week');

  return (
    <SegmentedControl
      label="Show"
      options={[
        { label: 'Day', value: 'day' },
        { label: 'Week', value: 'week' },
        { label: 'Month', value: 'month' },
      ]}
      value={value}
      onChange={setValue}
    />
  );
}

import type { ReactNode } from 'react';
import { useState } from 'react';
import { Inline, Switch } from '../../src/index.ts';

export default function SwitchSection(): ReactNode {
  const [isOn, setOn] = useState(true);

  return (
    <Inline>
      <Switch label="Water at night" isOn={isOn} onChange={setOn} />
      <Switch label="Water at noon" isOn={!isOn} onChange={() => {}} />
      <Switch label="Water in the rain" disabled isOn={false} onChange={() => {}} />
    </Inline>
  );
}

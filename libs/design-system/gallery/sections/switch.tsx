import { useId, useState } from 'react';
import { css } from '../../src/css.ts';
import { Switch } from '../../src/index.ts';

const row = css({ alignItems: 'center', display: 'flex', gap: '4' });

export default function SwitchSection() {
  const id = useId();
  const [isOn, setIsOn] = useState(true);

  return (
    <div className={row}>
      <span id={id}>Water at night</span>
      <Switch aria-labelledby={id} isOn={isOn} onChange={setIsOn} />
      <Switch isOn={false} label="Feed on Sundays" onChange={() => {}} />
      <Switch disabled isOn label="Keep the pump on" onChange={() => {}} />
    </div>
  );
}

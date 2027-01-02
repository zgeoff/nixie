import { useState } from 'react';
import { css } from '../../src/css.ts';
import { TickGroup, TickRow } from '../../src/index.ts';

const days = ['Monday', 'Wednesday', 'Friday', 'Sunday'];
const stack = css({ display: 'flex', flexDirection: 'column', gap: '4', minWidth: '0' });

export default function TickGroupSection() {
  const [chosen, setChosen] = useState<readonly string[]>(['Monday']);

  const rows = days.map((day) => (
    <TickRow
      isTicked={chosen.includes(day)}
      key={day}
      label={day}
      onTick={(isTicked) => {
        const others = chosen.filter((each) => each !== day);

        setChosen([...others, ...(isTicked ? [day] : [])]);
      }}
    />
  ));

  return (
    <div className={stack}>
      <TickGroup hint="The tap opens at six on each of these." legend="Watering days">
        {rows}
      </TickGroup>
      <TickGroup error="Choose at least one plant." legend="Plants to water">
        <TickRow isTicked={false} label="Basil" onTick={() => {}} />
        <TickRow isTicked={false} label="Thyme" onTick={() => {}} />
      </TickGroup>
    </div>
  );
}

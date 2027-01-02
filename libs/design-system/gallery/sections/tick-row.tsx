import { useState } from 'react';
import { TickRow } from '../../src/index.ts';

export default function TickRowSection() {
  const [isWatered, setIsWatered] = useState(true);
  const [isFed, setIsFed] = useState(false);

  return (
    <div>
      <TickRow isTicked={isWatered} label="Watered" onTick={setIsWatered} />
      <TickRow
        detail="Half a can for each plant, at the roots. Skip it in a week with a lot of rain."
        isTicked={isFed}
        label="Fed"
        onTick={setIsFed}
      />
      <TickRow isDisabled isTicked label="Planted" onTick={setIsFed} />
    </div>
  );
}

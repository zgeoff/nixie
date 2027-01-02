import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { Inline, Radio } from '../../src/index.ts';

const beds = ['North bed', 'South bed', 'The long bed by the back door'];

export default function RadioSection(): ReactNode {
  const [bed, setBed] = useState('North bed');
  const name = useId();

  return (
    <Inline aria-label="Bed to water first" gap="loose" role="radiogroup">
      {beds.map((each) => (
        <Radio
          isPicked={bed === each}
          key={each}
          label={each}
          name={name}
          onPick={() => {
            setBed(each);
          }}
        />
      ))}
      <Radio isDisabled isPicked={false} label="Flooded bed" name={name} onPick={() => {}} />
    </Inline>
  );
}

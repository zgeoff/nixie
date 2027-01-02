import type { ReactNode } from 'react';
import { Inline, SlippedCard, SlippedName } from '../../src/index.ts';
import { css } from '../../src/styled-system/css';

export default function SlippedCardSection(): ReactNode {
  return (
    <Inline gap="loose">
      {(['bubble', 'card', 'panel'] as const).map((variant) => (
        <div className={css({ padding: '3' })} key={variant}>
          <SlippedCard variant={variant}>
            <p className={css({ padding: '4' })}>{variant}</p>
          </SlippedCard>
        </div>
      ))}
      <SlippedName active>Garden</SlippedName>
      <SlippedName active={false}>Shed</SlippedName>
    </Inline>
  );
}

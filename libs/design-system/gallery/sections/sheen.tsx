import type { ReactNode } from 'react';
import { Sheen } from '../../src/index.ts';
import { css } from '../../src/styled-system/css';

export default function SheenSection(): ReactNode {
  return (
    <span
      className={css({
        backgroundColor: 'bright.sky',
        borderRadius: 'round',
        display: 'block',
        height: '44px',
        position: 'relative',
        width: '44px',
      })}
    >
      <Sheen size="44" tone="bright" />
    </span>
  );
}

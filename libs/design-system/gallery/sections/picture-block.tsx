import type { ReactNode } from 'react';
import { PictureBlock } from '../../src/index.ts';

export default function PictureBlockSection(): ReactNode {
  return (
    <svg aria-hidden="true" height="40" viewBox="0 0 120 40" width="120">
      {(['sky', 'pink', 'yellow', 'raised', 'blank'] as const).map((tone, index) => (
        <PictureBlock
          border={2}
          height={18}
          key={tone}
          radius={5}
          tone={tone}
          width={18}
          x={index * 22 + 2}
          y={10}
        />
      ))}
    </svg>
  );
}

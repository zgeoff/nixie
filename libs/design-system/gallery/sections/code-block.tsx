import type { ReactNode } from 'react';
import { CodeBlock } from '../../src/index.ts';

export default function CodeBlockSection(): ReactNode {
  return (
    <CodeBlock label="Watering plan">
      {Array.from(
        { length: 24 },
        (_, hour) => `${String(hour).padStart(2, '0')}:00  bed.water({ litres: 2 })`,
      ).join('\n')}
    </CodeBlock>
  );
}

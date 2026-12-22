import type { ContextBlock } from '../../types.ts';

export function buildFailedBlocks(detail: string): ContextBlock[] {
  return [
    {
      title: 'Context that could not be read',
      text: `Part of your context failed to load: ${detail}`,
      sources: [],
    },
  ];
}

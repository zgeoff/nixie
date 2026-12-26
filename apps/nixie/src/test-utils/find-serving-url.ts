import { parseLogLines } from '@heynixie/logger';

// The address in the line that nixie start prints once it serves, or null when no line holds one.
export function findServingURL(lines: readonly string[]): string | null {
  const url = parseLogLines(lines.join('\n')).find((line) => line.event === 'nixie.serving')?.[
    'url'
  ];

  return typeof url === 'string' ? url : null;
}

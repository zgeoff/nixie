import { expect, test } from 'bun:test';
import { formatFileLine } from './format-file-line.ts';

test('it rounds the point to two decimals', () => {
  const line = formatFileLine({
    label: 'Screen',
    file: { type: 'files.file', id: 'file-1' },
    facts: { name: 'screen.png', type: 'image/png' },
    point: { x: 0.1126, y: 0.5 },
  });

  expect(line).toBe('screen.png (image/png), at the point 0.11, 0.5');
});

import { expect, test } from 'bun:test';
import { countCodePoints } from './count-code-points.ts';

test.each([
  { name: 'nothing', text: '', count: 0 },
  { name: 'plain letters', text: 'rain', count: 4 },
  { name: 'emoji', text: '🌧🌧', count: 2 },
  { name: 'line breaks', text: 'a\nb', count: 3 },
])('it counts $name', (row) => {
  expect(countCodePoints(row.text)).toBe(row.count);
});

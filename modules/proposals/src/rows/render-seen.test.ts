import { expect, test } from 'bun:test';
import { renderSeen } from './render-seen';

test('it reads not seen yet for a card that no device reported', () => {
  expect(renderSeen(null)).toBe('not seen yet');
});

test('it reads the time of the first report', () => {
  expect(renderSeen(Date.parse('2026-11-02T10:00:00Z'))).toBe('seen 2026-11-02T10:00:00.000Z');
});
